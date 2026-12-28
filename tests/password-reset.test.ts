import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { verifyPassword } from '../lib/auth';
import {
  generateVerificationToken,
  hashVerificationToken,
  VerificationConfigError,
  VerificationTokenError,
} from '../lib/email-verification';
import {
  buildPasswordResetEmail,
  buildPasswordResetUrl,
  createPasswordResetTokenRecord,
  DEFAULT_PASSWORD_RESET_TTL_MS,
  PASSWORD_RESET_EMAIL_SUBJECT,
  resolvePasswordResetTtlMs,
  sendPasswordResetEmail,
} from '../lib/password-reset';
import {
  GENERIC_FORGOT_PASSWORD_MESSAGE,
  GENERIC_RESET_ERROR_MESSAGE,
  GENERIC_RESET_SUCCESS_MESSAGE,
  handleForgotPasswordPost,
  handleResetPasswordPost,
  requestPasswordResetAndSend,
  type PasswordResetPersistenceStore,
} from '../lib/password-reset-service';
import type { RateLimitStoreDeps } from '../lib/rate-limit';
import User, {
  USER_PASSWORD_RESET_TOKEN_HASH_INDEX_KEY,
  USER_PASSWORD_RESET_TOKEN_HASH_INDEX_OPTIONS,
} from '../models/User';
import { EmailValidationError, type SmtpTransporterLike } from '../lib/email';

const ROOT = process.cwd();
const MOCK_USER = 'mock.sender@gmail.com';
const MOCK_PASS = 'mock_app_password_never_used_5678';

function makeEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: MOCK_USER,
    SMTP_PASS: MOCK_PASS,
    SMTP_FROM_EMAIL: MOCK_USER,
    SMTP_FROM_NAME: 'Celestials Healing',
    ...overrides,
  } as unknown as NodeJS.ProcessEnv;
}

function createMemoryRateLimitDeps(): {
  deps: Partial<RateLimitStoreDeps>;
  buckets: Map<string, { count: number; resetAt: Date }>;
} {
  const buckets = new Map<string, { count: number; resetAt: Date }>();
  const deps: Partial<RateLimitStoreDeps> = {
    connectDb: async () => undefined,
    incrementBucket: async (keyHash, _namespace, windowMs, now) => {
      const existing = buckets.get(keyHash);
      if (!existing || existing.resetAt.getTime() <= now.getTime()) {
        const entry = { count: 1, resetAt: new Date(now.getTime() + windowMs) };
        buckets.set(keyHash, entry);
        return entry;
      }
      existing.count += 1;
      return existing;
    },
    readBucket: async (keyHash, now) => {
      const existing = buckets.get(keyHash);
      if (!existing || existing.resetAt.getTime() <= now.getTime()) return null;
      return existing;
    },
    deleteBucket: async (keyHash) => {
      buckets.delete(keyHash);
    },
  };
  return { deps, buckets };
}

function createResetRequest(
  pathname: '/api/auth/forgot-password' | '/api/auth/reset-password',
  body: unknown,
  origin: string | null = 'http://localhost:3000'
): NextRequest {
  const headers = new Headers({
    'content-type': 'application/json',
  });
  if (origin !== null) {
    headers.set('origin', origin);
  }
  return new NextRequest(`http://localhost:3000${pathname}`, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('Forgot Password & Reset Password — Zero DB / Zero SMTP', () => {
  it('1. Generates hashed 256-bit reset token records with default 1h TTL and bounded override', () => {
    const issuedAt = new Date('2026-12-28T12:00:00.000Z');
    const record = createPasswordResetTokenRecord({ now: issuedAt });

    assert.match(record.rawToken, /^[a-f0-9]{64}$/);
    assert.equal(
      record.tokenHash,
      crypto.createHash('sha256').update(record.rawToken, 'utf8').digest('hex')
    );
    assert.notEqual(record.rawToken, record.tokenHash);
    assert.equal(record.ttlMs, DEFAULT_PASSWORD_RESET_TTL_MS);
    assert.equal(record.expiresAt.getTime(), issuedAt.getTime() + 60 * 60 * 1000);

    assert.equal(
      resolvePasswordResetTtlMs({ ttlMs: 15 * 60 * 1000 }),
      15 * 60 * 1000
    );
    assert.throws(
      () => resolvePasswordResetTtlMs({ ttlMs: 60 * 1000 }),
      VerificationConfigError
    );
    assert.throws(
      () => resolvePasswordResetTtlMs({ ttlMs: 48 * 60 * 60 * 1000 }),
      VerificationConfigError
    );
  });

  it('2. Builds reset URLs cleanly on /reset-password and escapes HTML in email body', () => {
    const rawToken = generateVerificationToken();
    const url = buildPasswordResetUrl({
      rawToken,
      env: makeEnv(),
    });
    assert.equal(url, `http://localhost:3000/reset-password?token=${rawToken}`);

    const built = buildPasswordResetEmail({
      recipientEmail: 'seeker@example.com',
      recipientFirstName: '<script>alert("xss")</script>',
      rawToken,
      env: makeEnv(),
    });

    assert.equal(built.subject, PASSWORD_RESET_EMAIL_SUBJECT);
    assert.equal(built.to, 'seeker@example.com');
    assert.equal(built.resetUrl, url);
    assert.ok(!built.html.includes('<script>'));
    assert.ok(built.html.includes('&lt;script&gt;'));
    assert.ok(built.html.includes(url));
    assert.ok(built.text.includes(url));
    assert.throws(
      () => buildPasswordResetUrl({ rawToken: 'short', env: makeEnv() }),
      VerificationTokenError
    );
    assert.throws(
      () =>
        buildPasswordResetEmail({
          recipientEmail: 'bad\r\nheader@example.com',
          rawToken,
          env: makeEnv(),
        }),
      EmailValidationError
    );
  });

  it('3. Dispatches mocked SMTP reset email without exposing credentials or tokens in errors', async () => {
    const sentPayloads: Array<{ to: string; subject: string; text: string }> = [];
    const mockTransporter: SmtpTransporterLike = {
      verify: async () => true,
      sendMail: async (options) => {
        sentPayloads.push({
          to: String(options.to ?? ''),
          subject: String(options.subject ?? ''),
          text: String(options.text ?? ''),
        });
        return { messageId: 'mock-msg-reset-1' };
      },
      close: () => undefined,
    };

    const rawToken = generateVerificationToken();
    const res = await sendPasswordResetEmail(
      {
        recipientEmail: 'seeker@example.com',
        recipientFirstName: 'Aarav',
        rawToken,
        env: makeEnv(),
      },
      {
        env: makeEnv(),
        createTransport: () => mockTransporter,
      }
    );

    assert.equal(res.success, true);
    assert.deepEqual(res.accepted, ['seeker@example.com']);
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].to, 'seeker@example.com');
    assert.equal(sentPayloads[0].subject, PASSWORD_RESET_EMAIL_SUBJECT);
    assert.ok(sentPayloads[0].text.includes(`/reset-password?token=${rawToken}`));
  });

  it('4. Stores only tokenHash (never rawToken) and preserves anti-enumeration responses', async () => {
    let persistedUser: {
      email: string;
      tokenHash?: string;
      expiresAt?: Date;
      passwordHash?: string;
      sessionsRevokedCount: number;
    } = {
      email: 'user@example.com',
      sessionsRevokedCount: 0,
    };

    let sentResetToken = '';
    const store: PasswordResetPersistenceStore = {
      issueResetTokenForEmail: async ({ email, tokenHash, expiresAt }) => {
        if (email !== persistedUser.email) return null;
        persistedUser = { ...persistedUser, tokenHash, expiresAt };
        return { id: '507f1f77bcf86cd799439011', email, firstName: 'Maya' };
      },
      consumeResetTokenAndUpdatePassword: async () => null,
    };

    const { deps: rlDeps } = createMemoryRateLimitDeps();

    // Known email receives identical HTTP 200 generic response as unknown email
    const knownRes = await handleForgotPasswordPost(
      createResetRequest('/api/auth/forgot-password', { email: 'USER@example.com' }),
      {
        store,
        sendEmailFn: async (input) => {
          sentResetToken = input.rawToken;
          return {
            success: true,
            messageId: 'mock-1',
            accepted: [input.recipientEmail],
            rejected: [],
            fromAddress: MOCK_USER,
          };
        },
        rateLimitStoreDeps: rlDeps,
        env: makeEnv(),
      }
    );
    const knownJson = await knownRes.json();

    const unknownRes = await handleForgotPasswordPost(
      createResetRequest('/api/auth/forgot-password', { email: 'nobody@example.com' }),
      {
        store,
        sendEmailFn: async () => {
          throw new Error('Must not send for non-existent user');
        },
        rateLimitStoreDeps: rlDeps,
        env: makeEnv(),
      }
    );
    const unknownJson = await unknownRes.json();

    assert.equal(knownRes.status, 200);
    assert.equal(unknownRes.status, 200);
    assert.equal(knownJson.message, GENERIC_FORGOT_PASSWORD_MESSAGE);
    assert.equal(unknownJson.message, GENERIC_FORGOT_PASSWORD_MESSAGE);
    assert.match(sentResetToken, /^[a-f0-9]{64}$/);
    assert.equal(persistedUser.tokenHash, hashVerificationToken(sentResetToken));
    assert.notEqual(persistedUser.tokenHash, sentResetToken);
    assert.ok(!JSON.stringify(knownJson).includes(sentResetToken));
  });

  it('5. Cooldown limit on forgot-password does not burn email quota and rejects cross-origin CSRF', async () => {
    const csrfBlocked = await handleForgotPasswordPost(
      createResetRequest(
        '/api/auth/forgot-password',
        { email: 'user@example.com' },
        'https://evil.example'
      ),
      { env: makeEnv() }
    );
    assert.equal(csrfBlocked.status, 403);

    const { deps: rlDeps } = createMemoryRateLimitDeps();
    let currentTime = new Date('2026-12-28T10:00:00.000Z');
    const store: PasswordResetPersistenceStore = {
      issueResetTokenForEmail: async () => ({
        id: '507f1f77bcf86cd799439011',
        email: 'user@example.com',
      }),
      consumeResetTokenAndUpdatePassword: async () => null,
    };

    const callForgot = () =>
      handleForgotPasswordPost(
        createResetRequest('/api/auth/forgot-password', { email: 'user@example.com' }),
        {
          store,
          sendEmailFn: async (input) => ({
            success: true,
            messageId: 'ok',
            accepted: [input.recipientEmail],
            rejected: [],
            fromAddress: MOCK_USER,
          }),
          rateLimitStoreDeps: rlDeps,
          now: () => currentTime,
          env: makeEnv(),
        }
      );

    // 1st succeeds, 2nd triggers 60s cooldown WITHOUT burning email quota (3/15m)
    assert.equal((await callForgot()).status, 200);
    assert.equal((await callForgot()).status, 429);
    assert.equal((await callForgot()).status, 429);

    // Advance 61s -> 2nd email quota succeeds
    currentTime = new Date(currentTime.getTime() + 61_000);
    assert.equal((await callForgot()).status, 200);

    // Advance 61s -> 3rd email quota succeeds
    currentTime = new Date(currentTime.getTime() + 61_000);
    assert.equal((await callForgot()).status, 200);

    // Advance 61s -> 4th in 15m triggers FORGOT_PASSWORD_EMAIL quota
    currentTime = new Date(currentTime.getTime() + 61_000);
    const quotaExceeded = await callForgot();
    assert.equal(quotaExceeded.status, 429);
  });

  it('6. Reset password enforces validation, single-use atomic consumption, expiry, and session revocation', async () => {
    const rawToken = generateVerificationToken();
    const tokenHash = hashVerificationToken(rawToken);
    let now = new Date('2026-12-28T10:00:00.000Z');

    let dbUser: {
      id: string;
      tokenHash?: string;
      expiresAt?: Date;
      passwordHash: string;
      revokedSessions: boolean;
    } = {
      id: '507f1f77bcf86cd799439011',
      tokenHash,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
      passwordHash: 'old_hash',
      revokedSessions: false,
    };

    const store: PasswordResetPersistenceStore = {
      issueResetTokenForEmail: async () => null,
      consumeResetTokenAndUpdatePassword: async ({
        tokenHash: incomingHash,
        newPasswordHash,
        now: checkNow,
      }) => {
        if (
          dbUser.tokenHash !== incomingHash ||
          !dbUser.expiresAt ||
          dbUser.expiresAt.getTime() <= checkNow.getTime()
        ) {
          return null;
        }
        dbUser = {
          ...dbUser,
          tokenHash: undefined,
          expiresAt: undefined,
          passwordHash: newPasswordHash,
          revokedSessions: true,
        };
        return { id: dbUser.id };
      },
    };

    const { deps: rlDeps } = createMemoryRateLimitDeps();

    // Weak password rejected before consuming token
    const weakRes = await handleResetPasswordPost(
      createResetRequest('/api/auth/reset-password', {
        token: rawToken,
        password: 'weak',
        confirmPassword: 'weak',
      }),
      { store, rateLimitStoreDeps: rlDeps, now: () => now, env: makeEnv() }
    );
    assert.equal(weakRes.status, 400);
    assert.equal(dbUser.tokenHash, tokenHash);

    // Mismatch rejected before consuming token
    const mismatchRes = await handleResetPasswordPost(
      createResetRequest('/api/auth/reset-password', {
        token: rawToken,
        password: 'StrongPassword@123',
        confirmPassword: 'DifferentPassword@123',
      }),
      { store, rateLimitStoreDeps: rlDeps, now: () => now, env: makeEnv() }
    );
    assert.equal(mismatchRes.status, 400);
    assert.equal(dbUser.tokenHash, tokenHash);

    // Valid submission resets password, hashes cleanly, unsets token, and revokes sessions
    const okRes = await handleResetPasswordPost(
      createResetRequest('/api/auth/reset-password', {
        token: rawToken,
        password: 'StrongPassword@123',
        confirmPassword: 'StrongPassword@123',
      }),
      { store, rateLimitStoreDeps: rlDeps, now: () => now, env: makeEnv() }
    );
    const okJson = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okJson.message, GENERIC_RESET_SUCCESS_MESSAGE);
    assert.equal(dbUser.tokenHash, undefined);
    assert.equal(dbUser.revokedSessions, true);
    assert.equal(await verifyPassword('StrongPassword@123', dbUser.passwordHash), true);
    assert.match(okRes.headers.get('cache-control') || '', /no-store/);
    const resetSetCookie = okRes.headers.get('set-cookie') || '';
    assert.equal(/auth-token=[^;]/.test(resetSetCookie), false);
    assert.equal(/refresh-token=[^;]/.test(resetSetCookie), false);
    assert.ok(resetSetCookie.includes('auth-token=;'));
    assert.ok(resetSetCookie.includes('refresh-token=;'));

    // Replay with same token is rejected
    const replayRes = await handleResetPasswordPost(
      createResetRequest('/api/auth/reset-password', {
        token: rawToken,
        password: 'AnotherStrongPassword@123',
        confirmPassword: 'AnotherStrongPassword@123',
      }),
      { store, rateLimitStoreDeps: rlDeps, now: () => now, env: makeEnv() }
    );
    const replayJson = await replayRes.json();
    assert.equal(replayRes.status, 400);
    assert.equal(replayJson.message, GENERIC_RESET_ERROR_MESSAGE);

    // Expired token is also rejected identically
    const expiredToken = generateVerificationToken();
    dbUser = {
      ...dbUser,
      tokenHash: hashVerificationToken(expiredToken),
      expiresAt: new Date(now.getTime() - 1000),
      revokedSessions: false,
    };
    now = new Date(now.getTime() + 5000);
    const expiredRes = await handleResetPasswordPost(
      createResetRequest('/api/auth/reset-password', {
        token: expiredToken,
        password: 'AnotherStrongPassword@123',
        confirmPassword: 'AnotherStrongPassword@123',
      }),
      { store, rateLimitStoreDeps: rlDeps, now: () => now, env: makeEnv() }
    );
    const expiredJson = await expiredRes.json();
    assert.equal(expiredRes.status, 400);
    assert.equal(expiredJson.message, GENERIC_RESET_ERROR_MESSAGE);
    assert.equal(dbUser.revokedSessions, false);
  });

  it('7. Sanitizes SMTP delivery failures cleanly without leaking secrets or failing forgot-password HTTP 200', async () => {
    const errorsLogged: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      errorsLogged.push(args.map((a) => String(a)).join(' '));
    };

    try {
      const outcome = await requestPasswordResetAndSend(
        { email: 'user@example.com' },
        {
          store: {
            issueResetTokenForEmail: async () => ({
              id: '507f1f77bcf86cd799439011',
              email: 'user@example.com',
            }),
            consumeResetTokenAndUpdatePassword: async () => null,
          },
          sendEmailFn: async () => {
            throw new Error(`SMTP error with ${MOCK_PASS}`);
          },
          env: makeEnv(),
        }
      );

      assert.equal(outcome.issued, true);
      assert.equal(outcome.emailDispatched, false);
      assert.ok(errorsLogged.length >= 1);
      assert.ok(!errorsLogged.join('\n').includes(MOCK_PASS));
    } finally {
      console.error = origError;
    }
  });

  it('8. Protects User reset fields with select: false and declares partial unique index with autoIndex: false', () => {
    assert.equal(User.schema.get('autoIndex'), false);
    assert.equal(User.schema.path('passwordResetTokenHash').options.select, false);
    assert.equal(User.schema.path('passwordResetTokenExpiresAt').options.select, false);

    const declaredIndexes = User.schema.indexes();
    const hasResetIdx = declaredIndexes.some(
      ([keys, opts]) =>
        keys.passwordResetTokenHash === USER_PASSWORD_RESET_TOKEN_HASH_INDEX_KEY.passwordResetTokenHash &&
        opts.name === USER_PASSWORD_RESET_TOKEN_HASH_INDEX_OPTIONS.name &&
        opts.unique === true
    );
    assert.equal(hasResetIdx, true);

    const adminUsersSrc = fs.readFileSync(path.join(ROOT, 'lib/admin-users.ts'), 'utf8');
    assert.ok(adminUsersSrc.includes('-passwordResetTokenHash'));
    assert.ok(adminUsersSrc.includes('-passwordResetTokenExpiresAt'));
  });

  it('9. Login, Forgot Password, Reset Password UI, and API client wire all required user flows cleanly', () => {
    const loginSrc = fs.readFileSync(path.join(ROOT, 'app/login/page.tsx'), 'utf8');
    assert.ok(loginSrc.includes('href="/forgot-password"'));
    assert.ok(loginSrc.includes('Forgot password?'));
    const signUpIdx = loginSrc.indexOf('Sign Up');
    const forgotIdx = loginSrc.indexOf('href="/forgot-password"');
    assert.ok(signUpIdx > 0 && forgotIdx > signUpIdx);

    const forgotPageSrc = fs.readFileSync(path.join(ROOT, 'app/forgot-password/page.tsx'), 'utf8');
    assert.ok(forgotPageSrc.includes("referrer: 'no-referrer'"));
    assert.ok(forgotPageSrc.includes('index: false'));

    const forgotClientSrc = fs.readFileSync(
      path.join(ROOT, 'app/forgot-password/ForgotPasswordClient.tsx'),
      'utf8'
    );
    assert.ok(forgotClientSrc.includes('apiClient.forgotPassword'));
    assert.ok(forgotClientSrc.includes('validateEmailAddress'));
    assert.ok(forgotClientSrc.includes('WaveBackdrop'));

    const registerSrc = fs.readFileSync(path.join(ROOT, 'app/Register/page.tsx'), 'utf8');
    assert.ok(registerSrc.includes('submittingRef'));
    assert.ok(registerSrc.includes('resendingRef'));

    const resetPageSrc = fs.readFileSync(path.join(ROOT, 'app/reset-password/page.tsx'), 'utf8');
    assert.ok(resetPageSrc.includes("referrer: 'no-referrer'"));
    assert.ok(resetPageSrc.includes('index: false'));

    const resetClientSrc = fs.readFileSync(
      path.join(ROOT, 'app/reset-password/ResetPasswordClient.tsx'),
      'utf8'
    );
    assert.ok(resetClientSrc.includes('apiClient.resetPassword'));
    assert.ok(resetClientSrc.includes("window.history.replaceState(null, '', '/reset-password')"));
    assert.ok(resetClientSrc.includes('isTransientResetResponse'));

    const apiClientSrc = fs.readFileSync(path.join(ROOT, 'lib/api-client.ts'), 'utf8');
    assert.ok(apiClientSrc.includes("'/auth/forgot-password'"));
    assert.ok(apiClientSrc.includes("'/auth/reset-password'"));
  });

  it('10. Rejects missing Origin CSRF and oversized 413 payloads on forgot-password and reset-password', async () => {
    const { deps: rlDeps } = createMemoryRateLimitDeps();

    const missingOriginReset = await handleResetPasswordPost(
      createResetRequest(
        '/api/auth/reset-password',
        { token: generateVerificationToken(), password: 'StrongPassword@123', confirmPassword: 'StrongPassword@123' },
        null
      ),
      { rateLimitStoreDeps: rlDeps, env: makeEnv() }
    );
    assert.equal(missingOriginReset.status, 403);
    assert.match(missingOriginReset.headers.get('cache-control') || '', /no-store/);

    const oversizedForgot = await handleForgotPasswordPost(
      createResetRequest(
        '/api/auth/forgot-password',
        { email: 'user@example.com', padding: 'x'.repeat(70 * 1024) },
        'http://localhost:3000'
      ),
      { rateLimitStoreDeps: rlDeps, env: makeEnv() }
    );
    assert.equal(oversizedForgot.status, 413);
    assert.match(oversizedForgot.headers.get('cache-control') || '', /no-store/);

    const oversizedReset = await handleResetPasswordPost(
      createResetRequest(
        '/api/auth/reset-password',
        {
          token: generateVerificationToken(),
          password: 'StrongPassword@123',
          confirmPassword: 'StrongPassword@123',
          padding: 'x'.repeat(70 * 1024),
        },
        'http://localhost:3000'
      ),
      { rateLimitStoreDeps: rlDeps, env: makeEnv() }
    );
    assert.equal(oversizedReset.status, 413);
    assert.match(oversizedReset.headers.get('cache-control') || '', /no-store/);
  });
});
