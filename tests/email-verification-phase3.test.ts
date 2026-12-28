import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import RateLimitBucket from '../models/RateLimitBucket';
import Session from '../models/Session';
import User, {
  USER_VERIFICATION_TOKEN_HASH_INDEX_KEY,
  USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS,
} from '../models/User';
import { handleSignupPost } from '../lib/auth-signup';
import {
  buildVerificationUrl,
  generateVerificationToken,
  hashVerificationToken,
} from '../lib/email-verification';
import {
  consumeVerificationToken,
  dispatchSignupVerificationEmail,
  GENERIC_RESEND_SUCCESS_MESSAGE,
  GENERIC_VERIFY_ERROR_MESSAGE,
  GENERIC_VERIFY_SUCCESS_MESSAGE,
  handleResendVerificationPost,
  handleVerifyEmailPost,
  rotateVerificationTokenAndSend,
  type VerificationPersistenceStore,
} from '../lib/email-verification-service';
import {
  sanitizeRedirectPath,
  sanitizeVerificationRedirectPath,
} from '../lib/password-policy';
import { RATE_LIMIT_POLICIES, type RateLimitStoreDeps } from '../lib/rate-limit';
import {
  isSafeToDropDisposableDatabase,
  redactMongoDbIdentity,
  resolveDisposableTestExecutionConfig,
  validateDisposableDbUri,
} from '../lib/disposable-db-guard';
import { POST as loginPOST } from '../app/api/auth/login/route';
import { EmailDeliveryError } from '../lib/email';

const ROOT = process.cwd();
const TEST_JWT_SECRET = 'phase3_email_verification_test_jwt_secret_987654';
const ADMIN_EMAIL = 'admin-phase3@example.com';

function makeJsonReq(
  url: string,
  method: string,
  body?: unknown,
  headers: Record<string, string> = {}
): NextRequest {
  const reqHeaders: Record<string, string> = {
    origin: 'http://localhost:3000',
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...headers,
  };
  return new NextRequest(url, {
    method,
    headers: reqHeaders,
    ...(body !== undefined
      ? { body: typeof body === 'string' ? body : JSON.stringify(body) }
      : {}),
  } as ConstructorParameters<typeof NextRequest>[1]);
}

function makeEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    JWT_SECRET: TEST_JWT_SECRET,
    ADMIN_EMAIL,
    ...overrides,
  } as unknown as NodeJS.ProcessEnv;
}

function createInMemoryRateLimitDeps(): Partial<RateLimitStoreDeps> {
  const buckets = new Map<string, { count: number; resetAt: Date }>();
  return {
    connectDb: async () => undefined,
    incrementBucket: async (keyHash, _namespace, windowMs, now) => {
      const existing = buckets.get(keyHash);
      if (!existing || existing.resetAt.getTime() <= now.getTime()) {
        const next = { count: 1, resetAt: new Date(now.getTime() + windowMs) };
        buckets.set(keyHash, next);
        return next;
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
}

interface MockUserDoc {
  _id: string;
  email: string;
  firstName: string;
  isVerified: boolean;
  verifiedAt?: Date;
  verificationToken?: string;
  verificationTokenHash?: string;
  verificationTokenExpiresAt?: Date;
}

function createInMemoryVerificationStore(
  initialUsers: MockUserDoc[]
): { store: VerificationPersistenceStore; users: MockUserDoc[] } {
  const users = initialUsers.map((u) => ({ ...u }));

  const store: VerificationPersistenceStore = {
    consumeByTokenHash: async (tokenHash, now) => {
      const target = users.find(
        (u) =>
          u.verificationTokenHash === tokenHash &&
          u.verificationTokenExpiresAt !== undefined &&
          u.verificationTokenExpiresAt.getTime() > now.getTime() &&
          u.isVerified !== true
      );
      if (!target) return null;

      target.isVerified = true;
      target.verifiedAt = now;
      delete target.verificationTokenHash;
      delete target.verificationTokenExpiresAt;
      delete target.verificationToken;

      return { id: target._id, isVerified: true, verifiedAt: target.verifiedAt };
    },

    rotateForUnverifiedUser: async ({ email, tokenHash, expiresAt }) => {
      const target = users.find((u) => u.email === email && u.isVerified !== true);
      if (!target) return null;

      target.verificationTokenHash = tokenHash;
      target.verificationTokenExpiresAt = expiresAt;
      delete target.verificationToken;

      return { id: target._id, email: target.email, firstName: target.firstName };
    },
  };

  return { store, users };
}

describe('SMTP Phase 3 — Complete Email Verification Integration (Zero DB / Mocked SMTP)', () => {
  it('1. Hardens redirect sanitization against double-encoded paths, backslashes, whitespace, and non-allowlisted destinations', () => {
    const token = generateVerificationToken();
    const badRedirects = [
      'https://evil.example',
      '//evil.example/path',
      '/\\evil.example',
      '/%2fevil.example',
      '/%5cevil.example',
      '/%252fevil.example',
      '/%255cevil.example',
      'javascript:alert(1)',
      '/courses?next=http://bad.com\nX-Inject: 1',
      '/courses /bad',
      '/unknown-external-route',
    ];

    for (const candidate of badRedirects) {
      assert.equal(sanitizeVerificationRedirectPath(candidate, '/'), '/');
      assert.equal(
        buildVerificationUrl({
          rawToken: token,
          redirectTo: candidate,
          env: makeEnv(),
        }),
        `http://localhost:3000/verify-email?token=${token}`
      );
    }

    assert.equal(sanitizeRedirectPath('/%252fevil', '/'), '/');
    assert.equal(sanitizeRedirectPath('/courses /space', '/'), '/');
    assert.equal(sanitizeVerificationRedirectPath('/courses/reiki-101', '/'), '/courses/reiki-101');
    assert.equal(sanitizeVerificationRedirectPath('/login', '/'), '/login');
  });

  it('2. Atomic token consumption, concurrency/replay resistance, expiry, and legacy plaintext cleanup', async () => {
    const rawToken = generateVerificationToken();
    const tokenHash = hashVerificationToken(rawToken);
    const issuedAt = new Date('2026-12-28T10:00:00.000Z');
    const expiresAt = new Date(issuedAt.getTime() + 60_000);

    const { store, users } = createInMemoryVerificationStore([
      {
        _id: 'user-1',
        email: 'seeker@example.com',
        firstName: 'Maya',
        isVerified: false,
        verificationToken: 'legacy_plaintext_token_to_unset',
        verificationTokenHash: tokenHash,
        verificationTokenExpiresAt: expiresAt,
      },
    ]);

    // Concurrent-style double verification: only the first succeeds
    const [first, second] = await Promise.all([
      consumeVerificationToken({ rawToken, now: issuedAt }, { store }),
      consumeVerificationToken({ rawToken, now: issuedAt }, { store }),
    ]);

    assert.deepEqual(first, { verified: true });
    assert.deepEqual(second, { verified: false });
    assert.equal(users[0].isVerified, true);
    assert.ok(users[0].verifiedAt instanceof Date);
    assert.equal(users[0].verificationTokenHash, undefined);
    assert.equal(users[0].verificationTokenExpiresAt, undefined);
    assert.equal(users[0].verificationToken, undefined);

    // Expired token is rejected
    const expiredToken = generateVerificationToken();
    const { store: expStore, users: expUsers } = createInMemoryVerificationStore([
      {
        _id: 'user-exp',
        email: 'expired@example.com',
        firstName: 'Rohan',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(expiredToken),
        verificationTokenExpiresAt: new Date(issuedAt.getTime() - 1),
      },
    ]);
    assert.deepEqual(
      await consumeVerificationToken({ rawToken: expiredToken, now: issuedAt }, { store: expStore }),
      { verified: false }
    );
    assert.equal(expUsers[0].isVerified, false);
  });

  it('3. Default Mongoose store issues exact atomic findOneAndUpdate query and unset operations', async () => {
    const rawToken = generateVerificationToken();
    const tokenHash = hashVerificationToken(rawToken);
    const now = new Date('2026-12-28T11:00:00.000Z');

    const origConnect = mongoose.connect;
    const origFindOneAndUpdate = User.findOneAndUpdate;
    let capturedFilter: Record<string, unknown> | null = null;
    let capturedUpdate: Record<string, unknown> | null = null;
    let capturedOptions: Record<string, unknown> | null = null;

    (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
      mongoose) as unknown as typeof mongoose.connect;
    (User as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = (
      filter: Record<string, unknown>,
      update: Record<string, unknown>,
      options: Record<string, unknown>
    ) => {
      capturedFilter = filter;
      capturedUpdate = update;
      capturedOptions = options;
      return {
        lean: async () => ({
          _id: new mongoose.Types.ObjectId(),
          isVerified: true,
          verifiedAt: now,
        }),
      };
    };

    try {
      const res = await consumeVerificationToken({ rawToken, now });
      assert.deepEqual(res, { verified: true });
      assert.ok(capturedFilter !== null);
      assert.deepEqual(capturedFilter, {
        verificationTokenHash: tokenHash,
        verificationTokenExpiresAt: { $gt: now },
        isVerified: { $ne: true },
      });
      assert.deepEqual(capturedUpdate, {
        $set: { isVerified: true, verifiedAt: now },
        $unset: {
          verificationTokenHash: 1,
          verificationTokenExpiresAt: 1,
          verificationToken: 1,
          requiresEmailVerification: 1,
        },
      });
      assert.equal(capturedOptions?.['returnDocument'], 'after');
    } finally {
      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
      (User as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = origFindOneAndUpdate;
      const g = global as typeof globalThis & { mongoose?: { conn: unknown; promise: unknown } };
      if (g.mongoose) {
        g.mongoose.conn = null;
        g.mongoose.promise = null;
      }
    }
  });

  it('4. POST /api/auth/verify-email enforces CSRF, rate limits, no-store headers, and creates no session', async () => {
    const rawToken = generateVerificationToken();
    const tokenHash = hashVerificationToken(rawToken);
    const now = new Date('2026-12-28T12:00:00.000Z');
    const { store } = createInMemoryVerificationStore([
      {
        _id: 'user-verify',
        email: 'verify@example.com',
        firstName: 'Ananya',
        isVerified: false,
        verificationTokenHash: tokenHash,
        verificationTokenExpiresAt: new Date(now.getTime() + 60_000),
      },
    ]);
    const rateLimitStoreDeps = createInMemoryRateLimitDeps();

    // Missing/untrusted Origin rejected by CSRF (403)
    const badOriginRes = await handleVerifyEmailPost(
      makeJsonReq(
        'http://localhost:3000/api/auth/verify-email',
        'POST',
        { token: rawToken },
        { origin: 'https://attacker.example' }
      ),
      { store, rateLimitStoreDeps, env: makeEnv(), now: () => now }
    );
    assert.equal(badOriginRes.status, 403);
    assert.match(badOriginRes.headers.get('cache-control') || '', /no-store/i);

    // Invalid/malformed token returns generic 400
    const badTokenRes = await handleVerifyEmailPost(
      makeJsonReq('http://localhost:3000/api/auth/verify-email', 'POST', { token: 'bad-token' }),
      { store, rateLimitStoreDeps, env: makeEnv(), now: () => now }
    );
    assert.equal(badTokenRes.status, 400);
    const badTokenJson = await badTokenRes.json();
    assert.equal(badTokenJson.message, GENERIC_VERIFY_ERROR_MESSAGE);

    // Valid token -> 200, no cookies created, no raw token/hash leaked
    const okRes = await handleVerifyEmailPost(
      makeJsonReq('http://localhost:3000/api/auth/verify-email', 'POST', { token: rawToken }),
      { store, rateLimitStoreDeps, env: makeEnv(), now: () => now }
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('set-cookie'), null);
    assert.match(okRes.headers.get('cache-control') || '', /no-store/i);
    const okJson = await okRes.json();
    assert.equal(okJson.success, true);
    assert.equal(okJson.message, GENERIC_VERIFY_SUCCESS_MESSAGE);
    assert.equal(JSON.stringify(okJson).includes(rawToken), false);
    assert.equal(JSON.stringify(okJson).includes(tokenHash), false);

    // Replay returns identical generic 400 error
    const replayRes = await handleVerifyEmailPost(
      makeJsonReq('http://localhost:3000/api/auth/verify-email', 'POST', { token: rawToken }),
      { store, rateLimitStoreDeps, env: makeEnv(), now: () => now }
    );
    assert.equal(replayRes.status, 400);
    assert.deepEqual(await replayRes.json(), badTokenJson);

    // Rate limit hits 429 after VERIFY_EMAIL_IP.max
    const limitIpDeps = createInMemoryRateLimitDeps();
    let saw429 = false;
    for (let i = 0; i <= RATE_LIMIT_POLICIES.VERIFY_EMAIL_IP.max; i += 1) {
      const r = await handleVerifyEmailPost(
        makeJsonReq('http://localhost:3000/api/auth/verify-email', 'POST', { token: 'invalid' }),
        { store, rateLimitStoreDeps: limitIpDeps, env: makeEnv(), now: () => now }
      );
      if (r.status === 429) saw429 = true;
    }
    assert.equal(saw429, true);

    // Confirm route file exports only POST (no GET endpoint)
    const verifyRouteSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'api', 'auth', 'verify-email', 'route.ts'),
      'utf8'
    );
    assert.equal(/\bexport\s+(?:async\s+)?function\s+GET\b/.test(verifyRouteSrc), false);
  });

  it('5. POST /api/auth/resend-verification prevents enumeration, rotates tokens cleanly, enforces cooldowns, and hides SMTP failures', async () => {
    const oldToken = generateVerificationToken();
    const now = new Date('2026-12-28T13:00:00.000Z');
    const { store, users } = createInMemoryVerificationStore([
      {
        _id: 'u-unverified',
        email: 'unverified@example.com',
        firstName: 'Kiran',
        isVerified: false,
        verificationToken: 'old_raw_legacy',
        verificationTokenHash: hashVerificationToken(oldToken),
        verificationTokenExpiresAt: new Date(now.getTime() + 60_000),
      },
      {
        _id: 'u-verified',
        email: 'verified@example.com',
        firstName: 'Dev',
        isVerified: true,
      },
      {
        _id: 'u-admin',
        email: ADMIN_EMAIL,
        firstName: 'Admin',
        isVerified: true,
      },
    ]);

    const sentPayloads: Array<{ to: string; token: string }> = [];
    const sendEmailFn = async (input: { recipientEmail: string; rawToken: string }) => {
      sentPayloads.push({ to: input.recipientEmail, token: input.rawToken });
      return {
        success: true as const,
        messageId: '<mock-resend@celestials>',
        accepted: [input.recipientEmail],
        rejected: [],
        fromAddress: 'mock@gmail.com',
      };
    };

    const rlDeps = createInMemoryRateLimitDeps();

    // 1) Unverified existing account -> rotated + 1 email sent
    const unverifiedRes = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: '  UNVERIFIED@example.com ',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => now }
    );
    assert.equal(unverifiedRes.status, 200);
    assert.equal(sentPayloads.length, 1);
    const newToken = sentPayloads[0].token;
    assert.notEqual(newToken, oldToken);
    assert.equal(users[0].verificationToken, undefined);
    assert.equal(users[0].verificationTokenHash, hashVerificationToken(newToken));

    // Old token must now fail, new token succeeds
    assert.deepEqual(await consumeVerificationToken({ rawToken: oldToken, now }, { store }), {
      verified: false,
    });

    // 2) Nonexistent, already-verified, and admin accounts -> IDENTICAL 200 body, 0 emails sent
    const nonExistentRes = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'ghost@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => now }
    );
    const verifiedRes = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'verified@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => now }
    );
    const adminRes = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: ADMIN_EMAIL,
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => now }
    );

    const expectedBody = { success: true, message: GENERIC_RESEND_SUCCESS_MESSAGE };
    assert.deepEqual(await unverifiedRes.json(), expectedBody);
    assert.deepEqual(await nonExistentRes.json(), expectedBody);
    assert.deepEqual(await verifiedRes.json(), expectedBody);
    assert.deepEqual(await adminRes.json(), expectedBody);
    assert.equal(sentPayloads.length, 1);

    // 3) Cooldown blocks immediate retry identically for existing AND nonexistent emails
    const cooldownExisting = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'unverified@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => now }
    );
    const cooldownGhost = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'ghost@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => now }
    );
    assert.equal(cooldownExisting.status, 429);
    assert.equal(cooldownGhost.status, 429);

    // 4) SMTP failure during resend logs sanitized error and returns identical generic 200
    const origError = console.error;
    const errLogs: string[] = [];
    console.error = (...args: unknown[]) => errLogs.push(args.map(String).join(' '));
    try {
      const smtpFailRes = await handleResendVerificationPost(
        makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
          email: 'unverified@example.com',
        }),
        {
          store,
          rateLimitStoreDeps: createInMemoryRateLimitDeps(),
          env: makeEnv(),
          now: () => now,
          sendEmailFn: async ({ rawToken: tok }) => {
            throw new EmailDeliveryError('SMTP boom', {
              name: 'Error',
              code: 'ECONNECTION',
            });
            void tok;
          },
        }
      );
      assert.equal(smtpFailRes.status, 200);
      assert.deepEqual(await smtpFailRes.json(), expectedBody);
      assert.equal(errLogs.join('\n').includes(users[0].verificationTokenHash || ''), false);
    } finally {
      console.error = origError;
    }

    // Also verify rotateVerificationTokenAndSend directly handles SMTP failures safely
    const rotateRes = await rotateVerificationTokenAndSend(
      { email: 'unverified@example.com' },
      {
        store,
        env: makeEnv(),
        sendEmailFn: async () => {
          throw new Error('Unexpected SMTP fail');
        },
      }
    );
    assert.deepEqual(rotateRes, { rotated: true, emailDispatched: false });
  });

  it('6. Signup stores hashed/expiring token cleanly (never plaintext), sets verificationEmailSent, and survives SMTP failure', async () => {
    const savedDocs: Array<Record<string, unknown>> = [];
    const origConnect = mongoose.connect;
    const origRateUpsert = RateLimitBucket.findOneAndUpdate;
    const origUserFindOne = User.findOne;
    const origUserSave = User.prototype.save;
    const origSessionCreate = Session.create;
    const origError = console.error;

    const logs: string[] = [];
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
      mongoose) as unknown as typeof mongoose.connect;
    (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => ({
      select: () => ({
        lean: async () => ({ count: 1, resetAt: new Date(Date.now() + 60_000) }),
      }),
    });
    (User as unknown as { findOne: unknown }).findOne = async () => null;
    (User.prototype as unknown as { save: () => Promise<unknown> }).save = async function saveMock(
      this: Record<string, unknown>
    ) {
      savedDocs.push({
        verificationToken: this.verificationToken,
        verificationTokenHash: this.verificationTokenHash,
        verificationTokenExpiresAt: this.verificationTokenExpiresAt,
        isVerified: this.isVerified,
      });
      return this;
    };
    (Session as unknown as { create: unknown }).create = async () => ({ _id: 'sess-1' });

    const prevSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = TEST_JWT_SECRET;

    try {
      let sentToken = '';
      const okSignup = await handleSignupPost(
        makeJsonReq('http://localhost:3000/api/auth/signup', 'POST', {
          firstName: 'Tara',
          lastName: 'Sharma',
          email: 'tara@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
          redirectTo: '/courses',
        }),
        {
          env: makeEnv(),
          sendEmailFn: async (input) => {
            sentToken = input.rawToken;
            return {
              success: true,
              messageId: '<mock-signup@celestials>',
              accepted: [input.recipientEmail],
              rejected: [],
              fromAddress: 'mock@gmail.com',
            };
          },
        }
      );

      assert.equal(okSignup.status, 201);
      const okJson = await okSignup.json();
      assert.equal(okJson.success, true);
      assert.equal(okJson.verificationEmailSent, true);
      assert.equal(okJson.requiresVerification, true);
      assert.equal(okJson.user.isVerified, false);
      assert.equal(okJson.user.requiresEmailVerification, true);
      assert.equal(okJson.user.verificationToken, undefined);
      assert.equal(okJson.user.verificationTokenHash, undefined);
      assert.equal(JSON.stringify(okJson).includes(sentToken), false);
      const okSetCookie = okSignup.headers.get('set-cookie') || '';
      assert.equal(/auth-token=[^;]/.test(okSetCookie), false);
      assert.equal(/refresh-token=[^;]/.test(okSetCookie), false);

      assert.equal(savedDocs.length, 1);
      assert.equal(savedDocs[0].verificationToken, undefined);
      assert.equal(savedDocs[0].verificationTokenHash, hashVerificationToken(sentToken));
      assert.ok(savedDocs[0].verificationTokenExpiresAt instanceof Date);

      // Non-blocking SMTP failure during signup still preserves registration without auto-logging in
      const failSignup = await handleSignupPost(
        makeJsonReq('http://localhost:3000/api/auth/signup', 'POST', {
          firstName: 'Riya',
          lastName: 'Verma',
          email: 'riya@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
        }),
        {
          env: makeEnv(),
          sendEmailFn: async () => {
            throw new EmailDeliveryError('Gateway down', { name: 'Error', code: 'ECONNRESET' });
          },
        }
      );

      assert.equal(failSignup.status, 201);
      const failJson = await failSignup.json();
      assert.equal(failJson.success, true);
      assert.equal(failJson.verificationEmailSent, false);
      assert.equal(failJson.requiresVerification, true);
      assert.equal(failJson.user.email, 'riya@example.com');
      const failSetCookie = failSignup.headers.get('set-cookie') || '';
      assert.equal(/auth-token=[^;]/.test(failSetCookie), false);
      assert.equal(/refresh-token=[^;]/.test(failSetCookie), false);
      assert.equal(logs.join('\n').includes(sentToken), false);

      const nonBlockingCheck = await dispatchSignupVerificationEmail(
        {
          recipientEmail: 'riya@example.com',
          rawToken: sentToken,
          env: makeEnv(),
        },
        {
          sendEmailFn: async () => {
            throw new Error('fail');
          },
        }
      );
      assert.equal(nonBlockingCheck, false);
    } finally {
      console.error = origError;
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
      (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = origRateUpsert;
      (User as unknown as { findOne: unknown }).findOne = origUserFindOne;
      (User.prototype as unknown as { save: unknown }).save = origUserSave;
      (Session as unknown as { create: unknown }).create = origSessionCreate;
      const g = global as typeof globalThis & { mongoose?: { conn: unknown; promise: unknown } };
      if (g.mongoose) {
        g.mongoose.conn = null;
        g.mongoose.promise = null;
      }
    }
  });

  it('7. Preserves non-blocking login for existing unverified users and admins', async () => {
    const { hashPassword } = await import('../lib/auth');
    const pwHash = await hashPassword('Password123');
    const origConnect = mongoose.connect;
    const origRateUpsert = RateLimitBucket.findOneAndUpdate;
    const origRateOne = RateLimitBucket.findOne;
    const origRateDelete = RateLimitBucket.deleteOne;
    const origUserFindOne = User.findOne;
    const origSessionCreate = Session.create;
    const prevSecret = process.env.JWT_SECRET;
    const prevAdmin = process.env.ADMIN_EMAIL;

    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.ADMIN_EMAIL = ADMIN_EMAIL;

    (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
      mongoose) as unknown as typeof mongoose.connect;
    (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => ({
      select: () => ({
        lean: async () => ({ count: 1, resetAt: new Date(Date.now() + 60_000) }),
      }),
    });
    (RateLimitBucket as unknown as { findOne: unknown }).findOne = () => ({
      select: () => ({ lean: async () => null }),
    });
    (RateLimitBucket as unknown as { deleteOne: unknown }).deleteOne = async () => undefined;
    (Session as unknown as { create: unknown }).create = async () => ({ _id: 'sess-login' });

    try {
      for (const account of [
        { email: 'legacy-unverified@example.com', expectAdmin: false },
        { email: ADMIN_EMAIL, expectAdmin: true },
      ]) {
        (User as unknown as { findOne: unknown }).findOne = async () => ({
          _id: new mongoose.Types.ObjectId(),
          email: account.email,
          firstName: 'Test',
          lastName: 'User',
          password: pwHash,
          isVerified: false,
          subscribeNewsletter: false,
          save: async () => undefined,
        });

        const res = await loginPOST(
          makeJsonReq('http://localhost:3000/api/auth/login', 'POST', {
            email: account.email,
            password: 'Password123',
            rememberMe: false,
          })
        );

        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.success, true);
        assert.equal(json.user.isVerified, false);
        assert.equal(json.user.isAdmin, account.expectAdmin);
      }

      // Newly signed-up unverified customer with requiresEmailVerification=true cannot log in until verified
      (User as unknown as { findOne: unknown }).findOne = async () => ({
        _id: new mongoose.Types.ObjectId(),
        email: 'new-unverified@example.com',
        firstName: 'New',
        lastName: 'Seeker',
        password: pwHash,
        isVerified: false,
        requiresEmailVerification: true,
        subscribeNewsletter: false,
        save: async () => undefined,
      });

      const blockedRes = await loginPOST(
        makeJsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'new-unverified@example.com',
          password: 'Password123',
          rememberMe: false,
        })
      );
      assert.equal(blockedRes.status, 403);
      const blockedJson = await blockedRes.json();
      assert.equal(blockedJson.success, false);
      assert.equal(blockedJson.code, 'EMAIL_NOT_VERIFIED');
      assert.equal(blockedRes.headers.get('set-cookie')?.includes('auth-token=') ?? false, false);

      // Once verified, login succeeds cleanly
      (User as unknown as { findOne: unknown }).findOne = async () => ({
        _id: new mongoose.Types.ObjectId(),
        email: 'new-unverified@example.com',
        firstName: 'New',
        lastName: 'Seeker',
        password: pwHash,
        isVerified: true,
        subscribeNewsletter: false,
        save: async () => undefined,
      });

      const verifiedLoginRes = await loginPOST(
        makeJsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'new-unverified@example.com',
          password: 'Password123',
          rememberMe: false,
        })
      );
      assert.equal(verifiedLoginRes.status, 200);
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
      if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevAdmin;
      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
      (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = origRateUpsert;
      (RateLimitBucket as unknown as { findOne: unknown }).findOne = origRateOne;
      (RateLimitBucket as unknown as { deleteOne: unknown }).deleteOne = origRateDelete;
      (User as unknown as { findOne: unknown }).findOne = origUserFindOne;
      (Session as unknown as { create: unknown }).create = origSessionCreate;
      const g = global as typeof globalThis & { mongoose?: { conn: unknown; promise: unknown } };
      if (g.mongoose) {
        g.mongoose.conn = null;
        g.mongoose.promise = null;
      }
    }
  });

  it('8. Verifies User schema safety, partial index spec, admin field exclusion, and frontend UI safety invariants', () => {
    // Schema checks (no DB connection)
    assert.equal(User.schema.get('autoIndex'), false);
    assert.equal(User.schema.path('verificationTokenHash')?.options?.select, false);
    assert.equal(User.schema.path('verificationTokenExpiresAt')?.options?.select, false);
    assert.equal(User.schema.path('verificationToken')?.options?.select, false);
    assert.ok(User.schema.path('verifiedAt'));
    assert.deepEqual(USER_VERIFICATION_TOKEN_HASH_INDEX_KEY, { verificationTokenHash: 1 });
    assert.deepEqual(USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS.partialFilterExpression, {
      verificationTokenHash: { $type: 'string' },
    });

    // No duplicate non-unique email index declaration in User.ts or dead generator in auth.ts
    const userModelSrc = fs.readFileSync(path.join(ROOT, 'models', 'User.ts'), 'utf8');
    const authLibSrc = fs.readFileSync(path.join(ROOT, 'lib', 'auth.ts'), 'utf8');
    assert.equal(userModelSrc.includes('UserSchema.index({ email: 1 })'), false);
    assert.equal(authLibSrc.includes('function generateVerificationToken'), false);

    // Admin Users excludes new verification fields
    const adminUsersSrc = fs.readFileSync(path.join(ROOT, 'lib', 'admin-users.ts'), 'utf8');
    assert.ok(adminUsersSrc.includes('verificationTokenHash'));
    assert.ok(adminUsersSrc.includes('verificationTokenExpiresAt'));

    // Frontend checks: /verify-email does NOT auto-verify on load & sets no-referrer metadata
    const verifyPageSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'verify-email', 'page.tsx'),
      'utf8'
    );
    const verifyClientSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'verify-email', 'VerifyEmailClient.tsx'),
      'utf8'
    );
    assert.ok(verifyPageSrc.includes("referrer: 'no-referrer'"));
    assert.ok(verifyPageSrc.includes('index: false'));
    assert.equal(verifyClientSrc.includes('useEffect'), false);
    assert.ok(verifyClientSrc.includes('handleConfirmVerification'));
    assert.ok(verifyClientSrc.includes('Verify My Email'));
    assert.ok(verifyClientSrc.includes('resultFocusRef'));
    assert.ok(verifyClientSrc.includes('window.history.replaceState'));
    assert.ok(verifyClientSrc.includes('sanitizeVerificationRedirectPath'));

    // Register & Login UI guidance checks
    const registerSrc = fs.readFileSync(path.join(ROOT, 'app', 'Register', 'page.tsx'), 'utf8');
    const loginSrc = fs.readFileSync(path.join(ROOT, 'app', 'login', 'page.tsx'), 'utf8');
    assert.ok(registerSrc.includes('verificationEmailSent'));
    assert.ok(registerSrc.includes('Resend Verification Email'));
    assert.ok(registerSrc.includes('Verify Your Email'));
    assert.ok(registerSrc.includes('Go to Sign In'));
    assert.equal(registerSrc.includes('login(response.user)'), false);
    assert.equal(loginSrc.includes('/verify-email'), false);
  });

  it('9. Cooldown 429 blocks do not burn the 15-minute resend email quota', async () => {
    let currentTimeMs = new Date('2026-12-28T14:00:00.000Z').getTime();
    const { store } = createInMemoryVerificationStore([
      {
        _id: 'u-cool',
        email: 'cool@example.com',
        firstName: 'Cool',
        isVerified: false,
      },
    ]);
    const rlDeps = createInMemoryRateLimitDeps();
    let emailsSent = 0;
    const sendEmailFn = async () => {
      emailsSent += 1;
      return {
        success: true as const,
        messageId: `<m-${emailsSent}>`,
        accepted: ['cool@example.com'],
        rejected: [],
        fromAddress: 'mock@gmail.com',
      };
    };

    // Call 1 at t=0 -> allowed (emailsSent = 1)
    const r1 = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'cool@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => new Date(currentTimeMs) }
    );
    assert.equal(r1.status, 200);
    assert.equal(emailsSent, 1);

    // 4 rapid clicks during 60s cooldown -> all return 429 without burning email quota
    for (let i = 1; i <= 4; i += 1) {
      currentTimeMs += 5_000;
      const blocked = await handleResendVerificationPost(
        makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
          email: 'cool@example.com',
        }),
        { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => new Date(currentTimeMs) }
      );
      assert.equal(blocked.status, 429);
    }

    // Advance past 60s cooldown -> 2nd and 3rd sends still succeed cleanly, 4th hits 15m quota
    currentTimeMs += 65_000;
    const r2 = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'cool@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => new Date(currentTimeMs) }
    );
    assert.equal(r2.status, 200);

    currentTimeMs += 65_000;
    const r3 = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'cool@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => new Date(currentTimeMs) }
    );
    assert.equal(r3.status, 200);
    assert.equal(emailsSent, 3);

    currentTimeMs += 65_000;
    const r4 = await handleResendVerificationPost(
      makeJsonReq('http://localhost:3000/api/auth/resend-verification', 'POST', {
        email: 'cool@example.com',
      }),
      { store, sendEmailFn, rateLimitStoreDeps: rlDeps, env: makeEnv(), now: () => new Date(currentTimeMs) }
    );
    assert.equal(r4.status, 429);
    assert.equal(emailsSent, 3);
  });

  it('10. Enforces CSRF/Origin rules for unauthenticated, authenticated, Referer, missing, and production verify/resend requests', async () => {
    const t1 = generateVerificationToken();
    const t2 = generateVerificationToken();
    const now = new Date('2026-12-28T15:00:00.000Z');
    const { store } = createInMemoryVerificationStore([
      {
        _id: 'u-csrf-1',
        email: 'csrf1@example.com',
        firstName: 'C1',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(t1),
        verificationTokenExpiresAt: new Date(now.getTime() + 60_000),
      },
      {
        _id: 'u-csrf-2',
        email: 'csrf2@example.com',
        firstName: 'C2',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(t2),
        verificationTokenExpiresAt: new Date(now.getTime() + 60_000),
      },
    ]);

    const makeNoOriginReq = (url: string, body: unknown, extraHeaders: Record<string, string> = {}) =>
      new NextRequest(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...extraHeaders },
        body: JSON.stringify(body),
      } as ConstructorParameters<typeof NextRequest>[1]);

    // Missing Origin & Referer (even with Bearer header) rejected on verify & resend
    const missingOriginVerify = await handleVerifyEmailPost(
      makeNoOriginReq('http://localhost:3000/api/auth/verify-email', { token: t1 }, {
        authorization: 'Bearer some_token',
      }),
      { store, rateLimitStoreDeps: createInMemoryRateLimitDeps(), env: makeEnv(), now: () => now }
    );
    assert.equal(missingOriginVerify.status, 403);

    const nullOriginResend = await handleResendVerificationPost(
      makeNoOriginReq('http://localhost:3000/api/auth/resend-verification', { email: 'csrf1@example.com' }, {
        origin: 'null',
      }),
      { store, rateLimitStoreDeps: createInMemoryRateLimitDeps(), env: makeEnv(), now: () => now }
    );
    assert.equal(nullOriginResend.status, 403);

    // Same-origin Referer fallback succeeds without login cookies
    const refererVerify = await handleVerifyEmailPost(
      makeNoOriginReq('http://localhost:3000/api/auth/verify-email', { token: t1 }, {
        referer: 'http://localhost:3000/verify-email?token=' + t1,
      }),
      { store, rateLimitStoreDeps: createInMemoryRateLimitDeps(), env: makeEnv(), now: () => now }
    );
    assert.equal(refererVerify.status, 200);
    assert.equal(refererVerify.headers.get('set-cookie'), null);

    // Production HTTPS Origin works even with pre-existing cookie, while HTTP origin fails 403
    const prodEnv = makeEnv({
      NODE_ENV: 'production',
      NEXT_PUBLIC_SITE_URL: 'https://celestials.in',
    });
    const prodHttpReject = await handleVerifyEmailPost(
      makeNoOriginReq('https://celestials.in/api/auth/verify-email', { token: t2 }, {
        origin: 'http://celestials.in',
      }),
      { store, rateLimitStoreDeps: createInMemoryRateLimitDeps(), env: prodEnv, now: () => now }
    );
    assert.equal(prodHttpReject.status, 403);

    const prodHttpsAllow = await handleVerifyEmailPost(
      makeNoOriginReq('https://celestials.in/api/auth/verify-email', { token: t2 }, {
        origin: 'https://celestials.in',
        cookie: 'auth-token=existing_session_cookie',
      }),
      { store, rateLimitStoreDeps: createInMemoryRateLimitDeps(), env: prodEnv, now: () => now }
    );
    assert.equal(prodHttpsAllow.status, 200);
    assert.equal(prodHttpsAllow.headers.get('set-cookie'), null);
  });

  it('11. Handles concurrent resend/verify races safely, keeps UI recoverable on transient failures, and guards disposable DB script', async () => {
    const now = new Date('2026-12-28T16:00:00.000Z');
    const signupToken = generateVerificationToken();
    const { store, users } = createInMemoryVerificationStore([
      {
        _id: 'u-race',
        email: 'race@example.com',
        firstName: 'Race',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(signupToken),
        verificationTokenExpiresAt: new Date(now.getTime() + 60_000),
      },
    ]);

    const issuedTokens: string[] = [];
    const sendEmailFn = async (input: { rawToken: string }) => {
      issuedTokens.push(input.rawToken);
      return {
        success: true as const,
        messageId: `<m-${issuedTokens.length}>`,
        accepted: ['race@example.com'],
        rejected: [],
        fromAddress: 'mock@gmail.com',
      };
    };

    // Simultaneous resends: only the final rotated hash remains active
    await Promise.all([
      rotateVerificationTokenAndSend({ email: 'race@example.com' }, { store, sendEmailFn, env: makeEnv(), now: () => now }),
      rotateVerificationTokenAndSend({ email: 'race@example.com' }, { store, sendEmailFn, env: makeEnv(), now: () => now }),
    ]);
    assert.equal(issuedTokens.length, 2);
    assert.deepEqual(
      await consumeVerificationToken({ rawToken: signupToken, now }, { store }),
      { verified: false }
    );
    const winningToken = issuedTokens.find(
      (tok) => hashVerificationToken(tok) === users[0].verificationTokenHash
    );
    assert.ok(winningToken);

    // Verification completes cleanly, and subsequent resend CANNOT revert isVerified or issue an active token
    assert.deepEqual(
      await consumeVerificationToken({ rawToken: winningToken, now }, { store }),
      { verified: true }
    );
    const postVerifyRotate = await rotateVerificationTokenAndSend(
      { email: 'race@example.com' },
      { store, sendEmailFn, env: makeEnv(), now: () => now }
    );
    assert.deepEqual(postVerifyRotate, { rotated: false, emailDispatched: false });
    assert.equal(users[0].isVerified, true);
    assert.equal(users[0].verificationTokenHash, undefined);

    // Frontend transient-error retry guard & synchronous double-click lock
    const verifyClientSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'verify-email', 'VerifyEmailClient.tsx'),
      'utf8'
    );
    assert.ok(verifyClientSrc.includes('submittingRef'));
    assert.ok(verifyClientSrc.includes('isTransientVerificationResponse'));
    assert.ok(verifyClientSrc.includes('Keep token and URL intact'));

    // Disposable DB test imports centralized safety guard
    const disposableSrc = fs.readFileSync(
      path.join(ROOT, 'tests', 'email-verification-db.disposable.test.ts'),
      'utf8'
    );
    assert.ok(disposableSrc.includes('resolveDisposableTestExecutionConfig'));
    assert.ok(disposableSrc.includes('isSafeToDropDisposableDatabase'));
  });

  it('12. Enforces strict disposable database guard rules without DB access', () => {
    // Requires explicit opt-in and never falls back to MONGODB_URI
    assert.equal(
      resolveDisposableTestExecutionConfig({
        MONGODB_URI: 'mongodb://127.0.0.1:27017/celestials_temp_test_x',
        DISPOSABLE_MONGODB_URI: 'mongodb://127.0.0.1:27017/celestials_temp_test_x',
      } as unknown as NodeJS.ProcessEnv).enabled,
      false
    );
    assert.equal(
      resolveDisposableTestExecutionConfig({
        CELESTIALS_RUN_DISPOSABLE_DB_TESTS: '1',
        MONGODB_URI: 'mongodb://127.0.0.1:27017/celestials_temp_test_x',
      } as unknown as NodeJS.ProcessEnv).enabled,
      false
    );

    const rejectedUris = [
      '',
      'not-a-uri',
      'mongodb+srv://cluster0.mongodb.net/celestials_temp_test_1',
      'mongodb://prod-host:27017/celestials_temp_test_1',
      'mongodb://127.0.0.1:27017,localhost:27018/celestials_temp_test_1',
      'mongodb://admin:secret@127.0.0.1:27017/celestials_temp_test_1',
      'mongodb://127.0.0.1:27017/celestials_temp_test_1?authSource=admin',
      'mongodb://127.0.0.1:27017/celestials',
      'mongodb://127.0.0.1:27017/celestials2',
      'mongodb://127.0.0.1:27017/celestials_temp_test_',
      'mongodb://127.0.0.1:27017/celestials_temp_test_prod',
      'mongodb://127.0.0.1:27017/celestials_temp_test_shared',
    ];
    for (const badUri of rejectedUris) {
      assert.equal(
        validateDisposableDbUri(badUri, 'mongodb://127.0.0.1:27017/celestials_temp_test_shared').ok,
        false,
        `Expected URI rejection for: ${badUri}`
      );
    }

    const valid = validateDisposableDbUri(
      'mongodb://127.0.0.1:27017/celestials_temp_test_email_verify_99',
      'mongodb://127.0.0.1:27017/celestials'
    );
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.dbName, 'celestials_temp_test_email_verify_99');
      assert.equal(valid.host, '127.0.0.1');
    }

    assert.equal(
      redactMongoDbIdentity('mongodb://user:secret@127.0.0.1:27017/celestials_temp_test_x').includes('secret'),
      false
    );

    // Cleanup guard fails closed unless every condition holds
    assert.equal(
      isSafeToDropDisposableDatabase({
        createdSafely: false,
        readyState: 1,
        connectedDbName: 'celestials_temp_test_x',
        connectedHost: '127.0.0.1',
        expectedDbName: 'celestials_temp_test_x',
      }),
      false
    );
    assert.equal(
      isSafeToDropDisposableDatabase({
        createdSafely: true,
        readyState: 1,
        connectedDbName: 'celestials',
        connectedHost: '127.0.0.1',
        expectedDbName: 'celestials',
      }),
      false
    );
    assert.equal(
      isSafeToDropDisposableDatabase({
        createdSafely: true,
        readyState: 1,
        connectedDbName: 'celestials_temp_test_x',
        connectedHost: 'db.remote.internal',
        expectedDbName: 'celestials_temp_test_x',
      }),
      false
    );
    assert.equal(
      isSafeToDropDisposableDatabase({
        createdSafely: true,
        readyState: 1,
        connectedDbName: 'celestials_temp_test_x',
        connectedHost: '127.0.0.1',
        expectedDbName: 'celestials_temp_test_x',
      }),
      true
    );
  });

  it('13. Reflects email verification status, verifiedAt timestamp, and pending flag in Admin Users panel', async () => {
    const {
      mapUserDocToAdminUserRow,
      mapUserDocToAdminUserDetail,
      buildAdminUsersBaseMongoFilter,
    } = await import('../lib/admin-users');

    const userId = new mongoose.Types.ObjectId('65b000000000000000000010');
    const createdAt = new Date('2026-12-28T09:00:00.000Z');
    const verifiedAt = new Date('2026-12-28T09:15:00.000Z');

    const pendingRow = mapUserDocToAdminUserRow(
      {
        _id: userId,
        firstName: 'Ananya',
        lastName: 'Rao',
        email: 'ananya@example.com',
        subscribeNewsletter: false,
        isVerified: false,
        requiresEmailVerification: true,
        createdAt,
        updatedAt: createdAt,
        currentlyLoggedIn: false,
        actionType: 'signup',
        actionTimestamp: createdAt,
      },
      0
    );
    assert.equal(pendingRow.isVerified, false);
    assert.equal(pendingRow.verificationPending, true);
    assert.equal(pendingRow.verifiedAt, undefined);

    const verifiedDetail = mapUserDocToAdminUserDetail(
      {
        _id: userId,
        firstName: 'Ananya',
        lastName: 'Rao',
        email: 'ananya@example.com',
        subscribeNewsletter: false,
        isVerified: true,
        verifiedAt,
        createdAt,
        updatedAt: verifiedAt,
        currentlyLoggedIn: false,
        actionType: 'signup',
        actionTimestamp: createdAt,
      },
      [],
      verifiedAt
    );
    assert.equal(verifiedDetail.isVerified, true);
    assert.equal(verifiedDetail.verificationPending, undefined);
    assert.equal(verifiedDetail.verifiedAt, verifiedAt.toISOString());

    assert.deepEqual(
      buildAdminUsersBaseMongoFilter({ search: '', verified: 'verified', newsletter: 'all' }),
      { isVerified: true }
    );
    assert.deepEqual(
      buildAdminUsersBaseMongoFilter({ search: '', verified: 'unverified', newsletter: 'all' }),
      { isVerified: { $ne: true } }
    );

    const adminUsersPageSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'admin', 'Users', 'page.tsx'),
      'utf8'
    );
    const adminUserModalSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'admin', 'Users', 'UserDetailsModal.tsx'),
      'utf8'
    );
    assert.ok(adminUsersPageSrc.includes('user.verifiedAt'));
    assert.ok(adminUsersPageSrc.includes('user.verificationPending'));
    assert.ok(adminUsersPageSrc.includes('refreshSignal={syncGeneration}'));
    assert.ok(adminUserModalSrc.includes('activeUser.verifiedAt'));
    assert.ok(adminUserModalSrc.includes('Awaiting email link verification'));
  });

  it('14. Unblocks unverified duplicate signups and blocked unverified logins with safe Resend Verification recovery', async () => {
    const origConnect = mongoose.connect;
    const origRateUpsert = RateLimitBucket.findOneAndUpdate;
    const origUserFindOne = User.findOne;

    (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
      mongoose) as unknown as typeof mongoose.connect;
    (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => ({
      select: () => ({
        lean: async () => ({ count: 1, resetAt: new Date(Date.now() + 60_000) }),
      }),
    });

    try {
      (User as unknown as { findOne: unknown }).findOne = async () => ({
        _id: new mongoose.Types.ObjectId(),
        email: 'pending@example.com',
        isVerified: false,
        requiresEmailVerification: true,
      });

      const pendingSignupRes = await handleSignupPost(
        makeJsonReq('http://localhost:3000/api/auth/signup', 'POST', {
          firstName: 'Pending',
          lastName: 'User',
          email: 'pending@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
        }),
        { env: makeEnv() }
      );
      assert.equal(pendingSignupRes.status, 409);
      const pendingJson = await pendingSignupRes.json();
      assert.equal(pendingJson.code, 'EMAIL_PENDING_VERIFICATION');
      assert.equal(pendingJson.requiresVerification, true);

      (User as unknown as { findOne: unknown }).findOne = async () => ({
        _id: new mongoose.Types.ObjectId(),
        email: 'verified-dup@example.com',
        isVerified: true,
        requiresEmailVerification: false,
      });

      const verifiedDupRes = await handleSignupPost(
        makeJsonReq('http://localhost:3000/api/auth/signup', 'POST', {
          firstName: 'Verified',
          lastName: 'User',
          email: 'verified-dup@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
        }),
        { env: makeEnv() }
      );
      assert.equal(verifiedDupRes.status, 409);
      const verifiedJson = await verifiedDupRes.json();
      assert.equal(verifiedJson.code, undefined);

      const registerSrc = fs.readFileSync(path.join(ROOT, 'app', 'Register', 'page.tsx'), 'utf8');
      const loginSrc = fs.readFileSync(path.join(ROOT, 'app', 'login', 'page.tsx'), 'utf8');
      const verifyClientSrc = fs.readFileSync(
        path.join(ROOT, 'app', 'verify-email', 'VerifyEmailClient.tsx'),
        'utf8'
      );
      assert.ok(registerSrc.includes('EMAIL_PENDING_VERIFICATION'));
      assert.ok(loginSrc.includes('EMAIL_NOT_VERIFIED'));
      assert.ok(loginSrc.includes('Resend Verification Email'));
      assert.ok(verifyClientSrc.includes('Request a new verification email'));
    } finally {
      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
      (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = origRateUpsert;
      (User as unknown as { findOne: unknown }).findOne = origUserFindOne;
      const g = global as typeof globalThis & { mongoose?: { conn: unknown; promise: unknown } };
      if (g.mongoose) {
        g.mongoose.conn = null;
        g.mongoose.promise = null;
      }
    }
  });
});
