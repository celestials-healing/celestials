import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { EmailDeliveryError, EmailValidationError, type SmtpTransporterLike } from '../lib/email';
import {
  buildVerificationEmail,
  buildVerificationUrl,
  createVerificationTokenRecord,
  DEFAULT_VERIFICATION_TOKEN_TTL_MS,
  EMAIL_VERIFICATION_HASH_HEX_LENGTH,
  EMAIL_VERIFICATION_TOKEN_HEX_LENGTH,
  escapeHtml,
  generateVerificationToken,
  hashVerificationToken,
  isValidVerificationTokenFormat,
  isVerificationTokenExpired,
  resolveVerificationBaseUrl,
  resolveVerificationTokenTtlMs,
  sendVerificationEmail,
  validateVerificationToken,
  VERIFICATION_EMAIL_SUBJECT,
  VerificationConfigError,
  VerificationTokenError,
  verifyTokenMatchAndExpiry,
} from '../lib/email-verification';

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

describe('SMTP Phase 3B-1 — Secure Email Verification Foundation (Zero DB / Zero SMTP)', () => {
  it('1. Generates unique 256-bit cryptographically random hex tokens', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 64; i += 1) {
      const token = generateVerificationToken();
      assert.equal(token.length, EMAIL_VERIFICATION_TOKEN_HEX_LENGTH);
      assert.match(token, /^[a-f0-9]{64}$/);
      assert.equal(isValidVerificationTokenFormat(token), true);
      tokens.add(token);
    }
    assert.equal(tokens.size, 64);

    const issuedAt = new Date('2026-12-28T12:00:00.000Z');
    const record = createVerificationTokenRecord({ now: issuedAt });
    assert.equal(record.rawToken.length, EMAIL_VERIFICATION_TOKEN_HEX_LENGTH);
    assert.equal(record.tokenHash.length, EMAIL_VERIFICATION_HASH_HEX_LENGTH);
    assert.notEqual(record.rawToken, record.tokenHash);
    assert.equal(record.ttlMs, DEFAULT_VERIFICATION_TOKEN_TTL_MS);
    assert.equal(record.expiresAt.getTime(), issuedAt.getTime() + 24 * 60 * 60 * 1000);
  });

  it('2. Produces deterministic SHA-256 hashes and different hashes for different tokens', () => {
    const rawToken = generateVerificationToken();
    const expectedDigest = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');

    assert.equal(hashVerificationToken(rawToken), expectedDigest);
    assert.equal(hashVerificationToken(rawToken.toUpperCase()), expectedDigest);

    const secondToken = generateVerificationToken();
    assert.notEqual(secondToken, rawToken);
    assert.notEqual(hashVerificationToken(secondToken), expectedDigest);
  });

  it('3. Rejects missing and malformed verification tokens without echoing token values', () => {
    const missingInputs: unknown[] = [undefined, null, ''];
    for (const candidate of missingInputs) {
      assert.throws(
        () => validateVerificationToken(candidate),
        (err: unknown) =>
          err instanceof VerificationTokenError && err.code === 'MISSING_TOKEN'
      );
    }

    const secretMarker = 'secret_invalid_token_marker_xyz';
    const malformedInputs: unknown[] = [
      123456,
      {},
      'abcd',
      'a'.repeat(63),
      'a'.repeat(65),
      'g'.repeat(64),
      ` ${'a'.repeat(64)}`,
      `${'a'.repeat(64)}\r\n`,
      `${secretMarker}_${'0'.repeat(40)}`,
    ];

    for (const candidate of malformedInputs) {
      assert.equal(isValidVerificationTokenFormat(candidate), false);
      assert.throws(
        () => validateVerificationToken(candidate),
        (err: unknown) => {
          assert.ok(err instanceof VerificationTokenError);
          assert.equal(err.code, 'INVALID_TOKEN_FORMAT');
          assert.equal(err.message.includes(secretMarker), false);
          return true;
        }
      );
      assert.throws(() => hashVerificationToken(candidate), VerificationTokenError);
    }
  });

  it('4. Checks expiration accurately including exact boundary conditions and fail-closed inputs', () => {
    const issuedAt = new Date('2026-12-28T10:00:00.000Z');
    const expiresAt = new Date(issuedAt.getTime() + DEFAULT_VERIFICATION_TOKEN_TTL_MS);

    // 1 ms before expiry -> still valid
    assert.equal(
      isVerificationTokenExpired(expiresAt, new Date(expiresAt.getTime() - 1)),
      false
    );
    // Exact expiry boundary -> expired
    assert.equal(isVerificationTokenExpired(expiresAt, new Date(expiresAt.getTime())), true);
    // Past expiry -> expired
    assert.equal(
      isVerificationTokenExpired(expiresAt, new Date(expiresAt.getTime() + 60_000)),
      true
    );

    // Missing/malformed expiry fails closed
    assert.equal(isVerificationTokenExpired(undefined, issuedAt), true);
    assert.equal(isVerificationTokenExpired(null, issuedAt), true);
    assert.equal(isVerificationTokenExpired('not-a-date', issuedAt), true);
    assert.equal(isVerificationTokenExpired(new Date('invalid'), issuedAt), true);

    // Constant-time match & expiry outcomes
    const record = createVerificationTokenRecord({ now: issuedAt });
    const otherRecord = createVerificationTokenRecord({ now: issuedAt });

    assert.deepEqual(
      verifyTokenMatchAndExpiry({
        rawToken: record.rawToken,
        storedTokenHash: record.tokenHash,
        expiresAt: record.expiresAt,
        now: new Date(record.expiresAt.getTime() - 1),
      }),
      { valid: true, tokenHash: record.tokenHash }
    );

    assert.deepEqual(
      verifyTokenMatchAndExpiry({
        rawToken: otherRecord.rawToken,
        storedTokenHash: record.tokenHash,
        expiresAt: record.expiresAt,
        now: issuedAt,
      }),
      { valid: false, reason: 'invalid' }
    );

    assert.deepEqual(
      verifyTokenMatchAndExpiry({
        rawToken: record.rawToken,
        storedTokenHash: record.tokenHash,
        expiresAt: record.expiresAt,
        now: new Date(record.expiresAt.getTime()),
      }),
      { valid: false, reason: 'expired' }
    );

    assert.deepEqual(
      verifyTokenMatchAndExpiry({
        rawToken: record.rawToken,
        storedTokenHash: record.tokenHash,
        expiresAt: record.expiresAt,
        isAlreadyVerified: true,
        now: issuedAt,
      }),
      { valid: false, reason: 'already_verified' }
    );

    assert.deepEqual(
      verifyTokenMatchAndExpiry({
        rawToken: record.rawToken,
        storedTokenHash: 'corrupted-hash',
        expiresAt: record.expiresAt,
        now: issuedAt,
      }),
      { valid: false, reason: 'invalid' }
    );
  });

  it('5. Enforces configurable TTL bounds and rejects invalid TTL configurations', () => {
    assert.equal(resolveVerificationTokenTtlMs({ env: makeEnv() }), 24 * 60 * 60 * 1000);
    assert.equal(
      resolveVerificationTokenTtlMs({
        env: makeEnv({ EMAIL_VERIFICATION_TTL_HOURS: '12' }),
      }),
      12 * 60 * 60 * 1000
    );

    for (const badHours of ['0', '-2', '0.01', '999', 'abc', 'Infinity']) {
      assert.throws(
        () =>
          resolveVerificationTokenTtlMs({
            env: makeEnv({ EMAIL_VERIFICATION_TTL_HOURS: badHours }),
          }),
        VerificationConfigError
      );
    }

    assert.throws(
      () => resolveVerificationTokenTtlMs({ ttlMs: 1000 }),
      VerificationConfigError
    );
  });

  it('6. Builds safe verification URLs, enforces HTTPS in production, and blocks open redirects', () => {
    const token = generateVerificationToken();

    assert.equal(
      resolveVerificationBaseUrl({
        env: makeEnv({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://celestials.in/' }),
      }),
      'https://celestials.in'
    );

    assert.equal(
      buildVerificationUrl({
        rawToken: token,
        redirectTo: '/courses',
        env: makeEnv({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://celestials.in' }),
      }),
      `https://celestials.in/verify-email?token=${token}&redirect=%2Fcourses`
    );

    // Malicious redirects are safely dropped
    assert.equal(
      buildVerificationUrl({
        rawToken: token,
        redirectTo: 'https://evil.example/phish',
        env: makeEnv({ NODE_ENV: 'development', NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' }),
      }),
      `http://localhost:3000/verify-email?token=${token}`
    );
    assert.equal(
      buildVerificationUrl({
        rawToken: token,
        redirectTo: '//evil.example/phish',
        env: makeEnv({ NODE_ENV: 'development', NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' }),
      }),
      `http://localhost:3000/verify-email?token=${token}`
    );

    // Invalid base URL configurations must fail closed
    const badSiteUrls: Array<{ env: NodeJS.ProcessEnv }> = [
      { env: makeEnv({ NEXT_PUBLIC_SITE_URL: undefined }) },
      { env: makeEnv({ NEXT_PUBLIC_SITE_URL: '*' }) },
      { env: makeEnv({ NEXT_PUBLIC_SITE_URL: 'not-a-url' }) },
      { env: makeEnv({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'http://celestials.in' }) },
      { env: makeEnv({ NODE_ENV: 'development', NEXT_PUBLIC_SITE_URL: 'http://example.com' }) },
      { env: makeEnv({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://user:pass@celestials.in' }) },
      { env: makeEnv({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://celestials.in/subpath' }) },
      { env: makeEnv({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://celestials.in/?x=1' }) },
    ];
    for (const candidate of badSiteUrls) {
      assert.throws(
        () => buildVerificationUrl({ rawToken: token, env: candidate.env }),
        VerificationConfigError
      );
    }
  });

  it('7. Builds escaped Celestials plain-text & HTML verification emails without calling SMTP', () => {
    const token = generateVerificationToken();
    const expiresAt = new Date('2026-12-29T12:00:00.000Z');
    const maliciousName = `<script>alert("xss")</script> & 'Arjun'\r\nBcc: evil@attacker.com`;

    assert.equal(escapeHtml(`<a>"test"&'x'</a>`), '&lt;a&gt;&quot;test&quot;&amp;&#39;x&#39;&lt;/a&gt;');

    const built = buildVerificationEmail({
      recipientEmail: '  Seeker@Example.com ',
      recipientFirstName: maliciousName,
      rawToken: token,
      expiresAt,
      env: makeEnv({ NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: 'https://celestials.in' }),
    });

    assert.equal(built.to, 'seeker@example.com');
    assert.equal(built.subject, VERIFICATION_EMAIL_SUBJECT);
    assert.equal(built.verificationUrl, `https://celestials.in/verify-email?token=${token}`);
    assert.ok(built.text.includes(built.verificationUrl));
    assert.ok(built.text.includes('24 hours'));
    assert.ok(built.text.includes(expiresAt.toUTCString()));
    assert.ok(built.text.includes('safely ignore this message'));

    // HTML escaping + absence of scripts/external trackers
    assert.equal(built.html.includes('<script>'), false);
    assert.equal(built.html.includes('alert("xss")'), false);
    assert.ok(built.html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
    assert.equal(/<img\b/i.test(built.html), false);
    assert.ok(built.html.includes('Celestials Healing'));
    assert.ok(built.html.includes(escapeHtml(built.verificationUrl)));

    assert.throws(
      () =>
        buildVerificationEmail({
          recipientEmail: 'not-an-email',
          rawToken: token,
          env: makeEnv(),
        }),
      EmailValidationError
    );
  });

  it('8. Sends via mocked SMTP transport without logging raw tokens or URLs, and handles failures safely', async () => {
    const token = generateVerificationToken();
    const logs: string[] = [];
    const origLog = console.log;
    const origError = console.error;

    console.log = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };
    console.error = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    };

    try {
      let sentMailCount = 0;
      const capture: { options: SMTPTransport.Options | null } = { options: null };
      let closedCount = 0;

      const mockTransport = (opts: SMTPTransport.Options): SmtpTransporterLike => {
        capture.options = opts;
        return {
          sendMail: async (mail) => {
            sentMailCount += 1;
            assert.equal(mail.to, 'member@example.com');
            assert.equal(mail.subject, VERIFICATION_EMAIL_SUBJECT);
            assert.ok(typeof mail.text === 'string' && mail.text.includes(token));
            return { messageId: '<mock-verify-msg@celestials.in>', accepted: ['member@example.com'], rejected: [] };
          },
          close: () => {
            closedCount += 1;
          },
        };
      };

      const res = await sendVerificationEmail(
        {
          recipientEmail: 'member@example.com',
          recipientFirstName: 'Asha',
          rawToken: token,
          env: makeEnv(),
        },
        { env: makeEnv(), createTransport: mockTransport }
      );

      assert.equal(res.success, true);
      assert.equal(sentMailCount, 1);
      assert.equal(closedCount, 1);
      const capturedOptions = capture.options;
      assert.ok(capturedOptions !== null);
      assert.equal(capturedOptions.requireTLS, true);

      // Delivery failure test: no token, URL, or SMTP credentials leaked in error or logs
      const failingFactory = (): SmtpTransporterLike => ({
        sendMail: async () => {
          throw Object.assign(
            new Error(`SMTP fail token=${token} pass=${MOCK_PASS} user=${MOCK_USER}`),
            { code: 'ETIMEDOUT' }
          );
        },
        close: () => {
          closedCount += 1;
        },
      });

      await assert.rejects(
        () =>
          sendVerificationEmail(
            {
              recipientEmail: 'member@example.com',
              recipientFirstName: 'Asha',
              rawToken: token,
              env: makeEnv(),
            },
            { env: makeEnv(), createTransport: failingFactory }
          ),
        (err: unknown) => {
          assert.ok(err instanceof EmailDeliveryError);
          const serialized = JSON.stringify(err);
          assert.equal(serialized.includes(token), false);
          assert.equal(serialized.includes(MOCK_PASS), false);
          assert.equal(serialized.includes(MOCK_USER), false);
          return true;
        }
      );

      const combinedLogs = logs.join('\n');
      assert.equal(combinedLogs.includes(token), false);
      assert.equal(combinedLogs.includes('/verify-email'), false);
      assert.equal(combinedLogs.includes(MOCK_PASS), false);
      assert.equal(combinedLogs.includes(MOCK_USER), false);
    } finally {
      console.log = origLog;
      console.error = origError;
    }
  });

  it('9. Keeps lib/email-verification cleanly database-independent and server-only', () => {
    const foundationSource = fs.readFileSync(
      path.join(ROOT, 'lib', 'email-verification.ts'),
      'utf8'
    );
    assert.doesNotMatch(foundationSource, /mongoose|models\/User|lib\/mongodb/);
    assert.ok(foundationSource.includes("typeof window !== 'undefined'"));
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'email', 'route.ts')), false);
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'mail', 'route.ts')), false);
  });
});
