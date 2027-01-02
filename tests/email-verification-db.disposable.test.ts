/**
 * Isolated Disposable MongoDB Integration Tests for SMTP Phase 3 Email Verification.
 *
 * SAFETY GUARD:
 * Executes ONLY when explicitly approved and launched with:
 *   - CELESTIALS_RUN_DISPOSABLE_DB_TESTS=1
 *   - DISPOSABLE_MONGODB_URI=mongodb://127.0.0.1:27017/celestials_temp_test_...
 * Refuses remote clusters, mongodb+srv://, credentials, multi-host lists, pre-populated
 * databases, dev/prod DB names, and any fallback to MONGODB_URI.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import {
  isSafeToDropDisposableDatabase,
  resolveDisposableTestExecutionConfig,
} from '../lib/disposable-db-guard';
import {
  generateVerificationToken,
  hashVerificationToken,
} from '../lib/email-verification';
import { EmailDeliveryError } from '../lib/email';

const GUARD = resolveDisposableTestExecutionConfig(process.env);
const TEST_JWT_SECRET = 'disposable_db_phase3_test_jwt_secret_123456';

function makeJsonPost(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  } as ConstructorParameters<typeof NextRequest>[1]);
}

describe(
  'SMTP Phase 3 — Isolated Disposable MongoDB Integration',
  { skip: !GUARD.enabled },
  () => {
    let createdSafely = false;
    let UserModel: typeof import('../models/User').default;
    let USER_VERIFICATION_TOKEN_HASH_INDEX_KEY: typeof import('../models/User').USER_VERIFICATION_TOKEN_HASH_INDEX_KEY;
    let USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS: typeof import('../models/User').USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS;
    let RateLimitBucketModel: typeof import('../models/RateLimitBucket').default;
    let SessionModel: typeof import('../models/Session').default;
    let handleSignupPost: typeof import('../lib/auth-signup').handleSignupPost;
    let consumeVerificationToken: typeof import('../lib/email-verification-service').consumeVerificationToken;
    let rotateVerificationTokenAndSend: typeof import('../lib/email-verification-service').rotateVerificationTokenAndSend;
    let handleVerifyEmailPost: typeof import('../lib/email-verification-service').handleVerifyEmailPost;
    let handleResendVerificationPost: typeof import('../lib/email-verification-service').handleResendVerificationPost;

    const testEnv = {
      NODE_ENV: 'test',
      NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
      JWT_SECRET: TEST_JWT_SECRET,
      ADMIN_EMAIL: 'admin-disposable@example.com',
    } as unknown as NodeJS.ProcessEnv;

    before(async () => {
      if (!GUARD.enabled) {
        throw new Error('Disposable test guard not enabled');
      }

      // Pin process MONGODB_URI strictly to the validated disposable DB URI before importing lib/mongodb
      process.env.MONGODB_URI = GUARD.uri;
      process.env.JWT_SECRET = TEST_JWT_SECRET;
      process.env.ADMIN_EMAIL = 'admin-disposable@example.com';

      const g = global as typeof globalThis & { mongoose?: { conn: unknown; promise: unknown } };
      if (g.mongoose) {
        g.mongoose.conn = null;
        g.mongoose.promise = null;
      }

      const { connectToDatabase } = await import('../lib/mongodb');
      await connectToDatabase();

      assert.equal(mongoose.connection.name, GUARD.dbName);
      assert.equal(mongoose.connection.host.toLowerCase(), GUARD.host);

      // Abort BEFORE creating anything if target DB already has existing collections
      const existingCollections = await mongoose.connection.db!
        .listCollections({}, { nameOnly: true })
        .toArray();
      assert.equal(
        existingCollections.length,
        0,
        `Refusing to run against non-empty database: ${GUARD.redacted}`
      );
      createdSafely = true;

      const userMod = await import('../models/User');
      UserModel = userMod.default;
      USER_VERIFICATION_TOKEN_HASH_INDEX_KEY = userMod.USER_VERIFICATION_TOKEN_HASH_INDEX_KEY;
      USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS =
        userMod.USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS;
      RateLimitBucketModel = (await import('../models/RateLimitBucket')).default;
      SessionModel = (await import('../models/Session')).default;
      ({ handleSignupPost } = await import('../lib/auth-signup'));
      ({
        consumeVerificationToken,
        rotateVerificationTokenAndSend,
        handleVerifyEmailPost,
        handleResendVerificationPost,
      } = await import('../lib/email-verification-service'));

      await UserModel.collection.createIndex({ email: 1 }, { unique: true, name: 'email_1' });
      await UserModel.collection.createIndex(
        USER_VERIFICATION_TOKEN_HASH_INDEX_KEY,
        USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS
      );
      await Promise.all([RateLimitBucketModel.createIndexes(), SessionModel.createIndexes()]);
    });

    after(async () => {
      if (!GUARD.enabled) return;

      if (
        isSafeToDropDisposableDatabase({
          createdSafely,
          readyState: mongoose.connection.readyState,
          connectedDbName: mongoose.connection.name,
          connectedHost: mongoose.connection.host,
          expectedDbName: GUARD.dbName,
        })
      ) {
        await mongoose.connection.db!.dropDatabase();
      }
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
      const g = global as typeof globalThis & { mongoose?: { conn: unknown; promise: unknown } };
      if (g.mongoose) {
        g.mongoose.conn = null;
        g.mongoose.promise = null;
      }
    });

    it('1. Index behavior: partial unique hash index enforces uniqueness on active hashes while allowing missing/null hashes', async () => {
      // Removing duplicate UserSchema.index({ email: 1 }) must allow clean createIndexes() without code 86
      await UserModel.createIndexes();

      const indexes = await UserModel.collection.indexes();
      const emailIdx = indexes.find((idx) => idx.name === 'email_1');
      const hashIdx = indexes.find((idx) => idx.name === 'verificationTokenHash_1');

      assert.ok(emailIdx && emailIdx.unique === true);
      assert.ok(hashIdx && hashIdx.unique === true);
      assert.deepEqual(hashIdx.key, { verificationTokenHash: 1 });
      assert.deepEqual(hashIdx.partialFilterExpression, {
        verificationTokenHash: { $type: 'string' },
      });

      // Multiple docs without hashes (missing and explicit null) succeed cleanly
      await UserModel.collection.insertMany([
        {
          firstName: 'MissingOne',
          lastName: 'User',
          email: 'missing-hash-1@example.com',
          password: 'hash',
          isVerified: false,
        },
        {
          firstName: 'NullOne',
          lastName: 'User',
          email: 'null-hash-1@example.com',
          password: 'hash',
          isVerified: false,
          verificationTokenHash: null,
        },
        {
          firstName: 'NullTwo',
          lastName: 'User',
          email: 'null-hash-2@example.com',
          password: 'hash',
          isVerified: false,
          verificationTokenHash: null,
        },
      ]);

      // Email uniqueness preserved
      await assert.rejects(
        () =>
          UserModel.create({
            firstName: 'DupEmail',
            lastName: 'User',
            email: 'missing-hash-1@example.com',
            password: 'hash',
          }),
        (err: { code?: number }) => err?.code === 11000
      );

      // Duplicate active token hash rejected cleanly with E11000
      const activeToken = generateVerificationToken();
      const activeHash = hashVerificationToken(activeToken);
      await UserModel.create({
        firstName: 'HashOwner',
        lastName: 'One',
        email: 'hash-owner-1@example.com',
        password: 'hash',
        isVerified: false,
        verificationTokenHash: activeHash,
        verificationTokenExpiresAt: new Date(Date.now() + 60_000),
      });

      await assert.rejects(
        () =>
          UserModel.create({
            firstName: 'HashOwner',
            lastName: 'Dup',
            email: 'hash-owner-dup@example.com',
            password: 'hash',
            isVerified: false,
            verificationTokenHash: activeHash,
            verificationTokenExpiresAt: new Date(Date.now() + 60_000),
          }),
        (err: { code?: number }) => err?.code === 11000
      );
    });

    it('2. Real token consumption: valid succeeds & unsets fields, prevents reuse/expired/invalid/already-verified, respects select: false', async () => {
      const validRaw = generateVerificationToken();
      const validDoc = await UserModel.create({
        firstName: 'Consume',
        lastName: 'Valid',
        email: 'consume-valid@example.com',
        password: 'hash',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(validRaw),
        verificationTokenExpiresAt: new Date(Date.now() + 120_000),
        verificationToken: 'legacy_plaintext_value',
      });

      // Default query respects select: false
      const defaultProj = await UserModel.findById(validDoc._id).lean();
      assert.equal(defaultProj?.verificationTokenHash, undefined);
      assert.equal(defaultProj?.verificationTokenExpiresAt, undefined);
      assert.equal(defaultProj?.verificationToken, undefined);

      // Consume valid token via HTTP handler
      const resOk = await handleVerifyEmailPost(
        makeJsonPost('http://localhost:3000/api/auth/verify-email', { token: validRaw }),
        { env: testEnv }
      );
      assert.equal(resOk.status, 200);
      assert.equal(resOk.headers.get('set-cookie'), null);

      const afterDb = await UserModel.collection.findOne({ _id: validDoc._id });
      assert.equal(afterDb?.isVerified, true);
      assert.ok(afterDb?.verifiedAt instanceof Date);
      assert.equal('verificationTokenHash' in (afterDb ?? {}), false);
      assert.equal('verificationTokenExpiresAt' in (afterDb ?? {}), false);
      assert.equal('verificationToken' in (afterDb ?? {}), false);

      // Reuse rejected
      const resReuse = await handleVerifyEmailPost(
        makeJsonPost('http://localhost:3000/api/auth/verify-email', { token: validRaw }),
        { env: testEnv }
      );
      assert.equal(resReuse.status, 400);

      // Expired token rejected without verifying
      const expRaw = generateVerificationToken();
      const expDoc = await UserModel.create({
        firstName: 'Consume',
        lastName: 'Expired',
        email: 'consume-expired@example.com',
        password: 'hash',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(expRaw),
        verificationTokenExpiresAt: new Date(Date.now() - 1000),
      });
      assert.deepEqual(await consumeVerificationToken({ rawToken: expRaw }), { verified: false });
      const expAfter = await UserModel.findById(expDoc._id).lean();
      assert.equal(expAfter?.isVerified, false);

      // Invalid token rejected
      assert.deepEqual(await consumeVerificationToken({ rawToken: generateVerificationToken() }), {
        verified: false,
      });

      // Already-verified account with leftover stale hash cannot be re-verified
      const staleVerifiedRaw = generateVerificationToken();
      const origVerifiedAt = new Date('2025-01-01T00:00:00.000Z');
      const alreadyVerifiedDoc = await UserModel.create({
        firstName: 'Already',
        lastName: 'Verified',
        email: 'already-verified@example.com',
        password: 'hash',
        isVerified: true,
        verifiedAt: origVerifiedAt,
        verificationTokenHash: hashVerificationToken(staleVerifiedRaw),
        verificationTokenExpiresAt: new Date(Date.now() + 60_000),
      });
      assert.deepEqual(await consumeVerificationToken({ rawToken: staleVerifiedRaw }), {
        verified: false,
      });
      const verifiedDb = await UserModel.findById(alreadyVerifiedDoc._id).lean();
      assert.equal(verifiedDb?.verifiedAt?.getTime(), origVerifiedAt.getTime());
    });

    it('3. Token rotation & SMTP failure isolation: invalidates old token, updates expiry, never unverifies or leaks tokens', async () => {
      const oldRaw = generateVerificationToken();
      const oldExpiry = new Date(Date.now() + 10_000);
      const userDoc = await UserModel.create({
        firstName: 'Rotate',
        lastName: 'Target',
        email: 'rotate-target@example.com',
        password: 'hash',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(oldRaw),
        verificationTokenExpiresAt: oldExpiry,
        verificationToken: 'old_raw_legacy',
      });

      const issued: string[] = [];
      const mockSend = async ({ rawToken }: { rawToken: string }) => {
        issued.push(rawToken);
        return {
          success: true as const,
          messageId: `<mock-${issued.length}>`,
          accepted: ['rotate-target@example.com'],
          rejected: [],
          fromAddress: 'mock@gmail.com',
        };
      };

      // Rotate via resend handler (persists real RateLimitBucket too)
      const resendOk = await handleResendVerificationPost(
        makeJsonPost('http://localhost:3000/api/auth/resend-verification', {
          email: 'rotate-target@example.com',
        }),
        { env: testEnv, sendEmailFn: mockSend }
      );
      assert.equal(resendOk.status, 200);
      assert.equal(issued.length, 1);

      // Cooldown immediately blocks 2nd resend with 429 in real RateLimitBucket
      const resendCooldown = await handleResendVerificationPost(
        makeJsonPost('http://localhost:3000/api/auth/resend-verification', {
          email: 'rotate-target@example.com',
        }),
        { env: testEnv, sendEmailFn: mockSend }
      );
      assert.equal(resendCooldown.status, 429);
      assert.equal(issued.length, 1);

      // Old token invalid, new expiry later, legacy plaintext removed
      const rotatedDoc = await UserModel.collection.findOne({ _id: userDoc._id });
      assert.equal('verificationToken' in (rotatedDoc ?? {}), false);
      assert.ok(rotatedDoc?.verificationTokenExpiresAt.getTime() > oldExpiry.getTime());
      assert.deepEqual(await consumeVerificationToken({ rawToken: oldRaw }), {
        verified: false,
      });

      // SMTP failure after rotation logs no secrets/tokens and allows subsequent retry & verification
      const logs: string[] = [];
      const origError = console.error;
      console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));
      let secondToken = '';
      try {
        const smtpFailRot = await rotateVerificationTokenAndSend(
          { email: 'rotate-target@example.com' },
          {
            env: testEnv,
            sendEmailFn: async ({ rawToken }) => {
              secondToken = rawToken;
              throw new EmailDeliveryError('Simulated SMTP outage', {
                name: 'Error',
                code: 'ETIMEDOUT',
              });
            },
          }
        );
        assert.deepEqual(smtpFailRot, { rotated: true, emailDispatched: false });
        assert.equal(logs.join('\n').includes(secondToken), false);
      } finally {
        console.error = origError;
      }

      // Retry succeeds and latest token verifies
      let retryToken = '';
      const retryRot = await rotateVerificationTokenAndSend(
        { email: 'rotate-target@example.com' },
        {
          env: testEnv,
          sendEmailFn: async ({ rawToken }) => {
            retryToken = rawToken;
            return {
              success: true as const,
              messageId: '<retry>',
              accepted: ['rotate-target@example.com'],
              rejected: [],
              fromAddress: 'mock@gmail.com',
            };
          },
        }
      );
      assert.deepEqual(retryRot, { rotated: true, emailDispatched: true });
      assert.deepEqual(await consumeVerificationToken({ rawToken: secondToken }), { verified: false });
      assert.deepEqual(await consumeVerificationToken({ rawToken: retryToken }), { verified: true });

      // Verified account cannot be reverted or rotated afterwards
      const postVerifiedRot = await rotateVerificationTokenAndSend(
        { email: 'rotate-target@example.com' },
        { env: testEnv, sendEmailFn: mockSend }
      );
      assert.deepEqual(postVerifiedRot, { rotated: false, emailDispatched: false });
      const finalDb = await UserModel.findById(userDoc._id).lean();
      assert.equal(finalDb?.isVerified, true);
    });

    it('4. Real parallel MongoDB concurrency: simultaneous consume, simultaneous rotation, verify-vs-rotate, and signup-vs-rotate', async () => {
      // A) Two simultaneous token consumptions -> strictly 1 wins
      const tokA = generateVerificationToken();
      await UserModel.create({
        firstName: 'Conc',
        lastName: 'Consume',
        email: 'conc-consume@example.com',
        password: 'hash',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(tokA),
        verificationTokenExpiresAt: new Date(Date.now() + 60_000),
      });
      const [c1, c2] = await Promise.all([
        consumeVerificationToken({ rawToken: tokA }),
        consumeVerificationToken({ rawToken: tokA }),
      ]);
      assert.equal(Number(c1.verified) + Number(c2.verified), 1);
      const afterConcConsume = await UserModel.collection.findOne({ email: 'conc-consume@example.com' });
      assert.equal(afterConcConsume?.isVerified, true);
      assert.equal('verificationTokenHash' in (afterConcConsume ?? {}), false);

      // B) Two simultaneous rotations -> only the surviving stored hash verifies cleanly
      await UserModel.create({
        firstName: 'Conc',
        lastName: 'Rotate',
        email: 'conc-rotate@example.com',
        password: 'hash',
        isVerified: false,
      });
      const rotIssued: string[] = [];
      const [r1, r2] = await Promise.all([
        rotateVerificationTokenAndSend(
          { email: 'conc-rotate@example.com' },
          {
            env: testEnv,
            sendEmailFn: async ({ rawToken }) => {
              rotIssued.push(rawToken);
              return { success: true, messageId: '<r1>', accepted: [], rejected: [], fromAddress: 'm@g.com' };
            },
          }
        ),
        rotateVerificationTokenAndSend(
          { email: 'conc-rotate@example.com' },
          {
            env: testEnv,
            sendEmailFn: async ({ rawToken }) => {
              rotIssued.push(rawToken);
              return { success: true, messageId: '<r2>', accepted: [], rejected: [], fromAddress: 'm@g.com' };
            },
          }
        ),
      ]);
      assert.equal(r1.rotated && r2.rotated, true);
      assert.equal(rotIssued.length, 2);
      const rotConsumes = await Promise.all([
        consumeVerificationToken({ rawToken: rotIssued[0] }),
        consumeVerificationToken({ rawToken: rotIssued[1] }),
      ]);
      assert.equal(Number(rotConsumes[0].verified) + Number(rotConsumes[1].verified), 1);

      // C) Parallel verify vs rotate race -> account ends consistent (never verified + active hash together)
      const tokRace = generateVerificationToken();
      await UserModel.create({
        firstName: 'Race',
        lastName: 'VerifyRotate',
        email: 'race-vr@example.com',
        password: 'hash',
        isVerified: false,
        verificationTokenHash: hashVerificationToken(tokRace),
        verificationTokenExpiresAt: new Date(Date.now() + 60_000),
      });
      let raceNewTok = '';
      const [vrConsume, vrRotate] = await Promise.all([
        consumeVerificationToken({ rawToken: tokRace }),
        rotateVerificationTokenAndSend(
          { email: 'race-vr@example.com' },
          {
            env: testEnv,
            sendEmailFn: async ({ rawToken }) => {
              raceNewTok = rawToken;
              return { success: true, messageId: '<vr>', accepted: [], rejected: [], fromAddress: 'm@g.com' };
            },
          }
        ),
      ]);
      const vrDb = await UserModel.collection.findOne({ email: 'race-vr@example.com' });
      if (vrConsume.verified) {
        assert.equal(vrRotate.rotated, false);
        assert.equal(vrDb?.isVerified, true);
        assert.equal('verificationTokenHash' in (vrDb ?? {}), false);
      } else {
        assert.equal(vrRotate.rotated, true);
        assert.equal(vrDb?.isVerified, false);
        assert.equal(vrDb?.verificationTokenHash, hashVerificationToken(raceNewTok));
        assert.deepEqual(await consumeVerificationToken({ rawToken: raceNewTok }), { verified: true });
      }

      // D) Real signup persistence vs immediate rotation
      let signupRaw = '';
      const signupRes = await handleSignupPost(
        makeJsonPost('http://localhost:3000/api/auth/signup', {
          firstName: 'Real',
          lastName: 'Signup',
          email: 'real-signup-rot@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
          agreeToTerms: true,
        }),
        {
          env: testEnv,
          sendEmailFn: async ({ rawToken }) => {
            signupRaw = rawToken;
            return { success: true, messageId: '<su>', accepted: [], rejected: [], fromAddress: 'm@g.com' };
          },
        }
      );
      assert.equal(signupRes.status, 202);
      const savedSignupRaw = await UserModel.collection.findOne({ email: 'real-signup-rot@example.com' });
      assert.equal('verificationToken' in (savedSignupRaw ?? {}), false);
      assert.equal(savedSignupRaw?.verificationTokenHash, hashVerificationToken(signupRaw));

      let postSignupRotRaw = '';
      await rotateVerificationTokenAndSend(
        { email: 'real-signup-rot@example.com' },
        {
          env: testEnv,
          sendEmailFn: async ({ rawToken }) => {
            postSignupRotRaw = rawToken;
            return { success: true, messageId: '<su2>', accepted: [], rejected: [], fromAddress: 'm@g.com' };
          },
        }
      );
      assert.deepEqual(await consumeVerificationToken({ rawToken: signupRaw }), { verified: false });
      assert.deepEqual(await consumeVerificationToken({ rawToken: postSignupRotRaw }), { verified: true });

      // E) Real signup when SMTP fails keeps account & session intact and recovers via resend
      const failSignupRes = await handleSignupPost(
        makeJsonPost('http://localhost:3000/api/auth/signup', {
          firstName: 'Fail',
          lastName: 'Smtp',
          email: 'real-signup-smtp-fail@example.com',
          password: 'Password123',
          confirmPassword: 'Password123',
          agreeToTerms: true,
        }),
        {
          env: testEnv,
          sendEmailFn: async () => {
            throw new EmailDeliveryError('Simulated SMTP outage during signup', {
              name: 'Error',
              code: 'ECONNRESET',
            });
          },
        }
      );
      assert.equal(failSignupRes.status, 202);
      const failSignupJson = await failSignupRes.json();
      assert.equal(failSignupJson.success, true);
      assert.equal(failSignupJson.requiresVerification, true);
      assert.equal(failSignupJson.user, undefined);

      let recoveredToken = '';
      const recoverRes = await handleResendVerificationPost(
        makeJsonPost('http://localhost:3000/api/auth/resend-verification', {
          email: 'real-signup-smtp-fail@example.com',
        }),
        {
          env: testEnv,
          sendEmailFn: async ({ rawToken }) => {
            recoveredToken = rawToken;
            return { success: true, messageId: '<rec>', accepted: [], rejected: [], fromAddress: 'm@g.com' };
          },
        }
      );
      assert.equal(recoverRes.status, 200);
      assert.deepEqual(await consumeVerificationToken({ rawToken: recoveredToken }), { verified: true });
    });
  }
);
