import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import RateLimitBucket from '../models/RateLimitBucket';
import Session from '../models/Session';
import User from '../models/User';
import {
  generateRefreshTokenId,
  generateSessionId,
  generateTokens,
  getUserFromToken,
  hashPassword,
  hashTokenIdentifier,
  isAdminEmail,
  isSessionActive,
  requireAdmin,
  verifyAdminToken,
  verifyPassword,
  verifyRefreshToken,
  verifyToken,
} from '../lib/auth';
import { validatePasswordComplexity } from '../lib/password-policy';
import { validateLoginData, validateSignupData } from '../lib/validation';
import { POST as loginPOST } from '../app/api/auth/login/route';
import { POST as signupPOST } from '../app/api/auth/signup/route';
import { POST as refreshPOST } from '../app/api/auth/refresh/route';
import { POST as logoutPOST } from '../app/api/auth/logout/route';
import { GET as meGET } from '../app/api/auth/me/route';
import { GET as adminPaymentsGET } from '../app/api/razorpay/Payments/route';
import { GET as adminUsersGET } from '../app/api/auth/Users/route';
import { GET as adminAnalyticsGET } from '../app/api/admin/analytics/route';

const ROOT = process.cwd();
const TEST_JWT_SECRET = 'prompt2_auth_security_test_jwt_secret_123456';
const ADMIN_EMAIL = 'admin-prompt2@example.com';
const CUSTOMER_EMAIL = 'customer-prompt2@example.com';
const ADMIN_ID = '507f1f77bcf86cd799439011';
const CUSTOMER_ID = '507f1f77bcf86cd799439022';

function makeAuthRequest(
  url: string,
  method: string,
  options?: {
    body?: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
  }
): NextRequest {
  const headers: Record<string, string> = {
    origin: 'http://localhost:3000',
    ...(options?.body ? { 'content-type': 'application/json' } : {}),
    ...(options?.headers ?? {}),
  };

  if (options?.cookies && Object.keys(options.cookies).length > 0) {
    headers.cookie = Object.entries(options.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  return new NextRequest(url, {
    method,
    headers,
    ...(options?.body ? { body: options.body } : {}),
  } as ConstructorParameters<typeof NextRequest>[1]);
}

function withMockEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevSecret = process.env.JWT_SECRET;
  const prevAdmin = process.env.ADMIN_EMAIL;
  const prevUri = process.env.MONGODB_URI;
  const prevTrust = process.env.TRUST_PROXY;

  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.ADMIN_EMAIL = ADMIN_EMAIL;
  process.env.MONGODB_URI = prevUri || 'mongodb://127.0.0.1:1/never_connected';
  delete process.env.TRUST_PROXY;

  return fn().finally(() => {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;

    if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = prevAdmin;

    if (prevUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevUri;

    if (prevTrust === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = prevTrust;

    const g = global as typeof globalThis & {
      mongoose?: { conn: unknown; promise: unknown };
    };
    if (g.mongoose) {
      g.mongoose.conn = null;
      g.mongoose.promise = null;
    }
  });
}

describe('Prompt 2 — Authentication & Account Security', () => {
  it('1. Rejects invalid credentials uniformly without leaking account existence', async () => {
    await withMockEnv(async () => {
      const passwordHash = await hashPassword('CorrectPass123');
      const origConnect = mongoose.connect;
      const origRateLimitUpsert = RateLimitBucket.findOneAndUpdate;
      const origRateLimitOne = RateLimitBucket.findOne;
      const origUserFindOne = User.findOne;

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

      (User as unknown as { findOne: unknown }).findOne = async ({ email }: { email: string }) => {
        if (email === CUSTOMER_EMAIL) {
          return {
            _id: new mongoose.Types.ObjectId(CUSTOMER_ID),
            email: CUSTOMER_EMAIL,
            password: passwordHash,
            firstName: 'Test',
            lastName: 'Customer',
            isVerified: false,
            subscribeNewsletter: false,
            save: async () => undefined,
          };
        }
        return null;
      };

      try {
        const missingUserRes = await loginPOST(
          makeAuthRequest('http://localhost:3000/api/auth/login', 'POST', {
            body: JSON.stringify({
              email: 'nonexistent@example.com',
              password: 'WrongPassword123',
              rememberMe: false,
            }),
          })
        );
        const wrongPassRes = await loginPOST(
          makeAuthRequest('http://localhost:3000/api/auth/login', 'POST', {
            body: JSON.stringify({
              email: CUSTOMER_EMAIL,
              password: 'WrongPassword123',
              rememberMe: false,
            }),
          })
        );

        assert.equal(missingUserRes.status, 401);
        assert.equal(wrongPassRes.status, 401);
        assert.match(missingUserRes.headers.get('cache-control') || '', /no-store/i);
        assert.match(wrongPassRes.headers.get('cache-control') || '', /no-store/i);

        const missingJson = await missingUserRes.json();
        const wrongPassJson = await wrongPassRes.json();
        assert.deepEqual(missingJson, wrongPassJson);
        assert.equal(missingJson.message, 'Invalid credentials');
        assert.equal(missingJson.errors?.[0]?.message, 'Invalid email or password');
      } finally {
        (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
        (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate =
          origRateLimitUpsert;
        (RateLimitBucket as unknown as { findOne: unknown }).findOne = origRateLimitOne;
        (User as unknown as { findOne: unknown }).findOne = origUserFindOne;
      }
    });
  });

  it('2. Rejects expired access tokens, refresh tokens used as access tokens, and revoked sessions across user/admin APIs', async () => {
    await withMockEnv(async () => {
      const sessionId = generateSessionId();
      const origConnect = mongoose.connect;
      const origSessionFindOne = Session.findOne;
      const origUserFindById = User.findById;

      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
        mongoose) as unknown as typeof mongoose.connect;

      let sessionRevoked = false;
      (Session as unknown as { findOne: unknown }).findOne = () => ({
        select: () => ({
          lean: async () => (sessionRevoked ? null : { _id: new mongoose.Types.ObjectId() }),
        }),
      });
      (User as unknown as { findById: unknown }).findById = () => ({
        select: () => ({
          lean: async () => ({
            _id: new mongoose.Types.ObjectId(ADMIN_ID),
            email: ADMIN_EMAIL,
            firstName: 'Admin',
            lastName: 'User',
            subscribeNewsletter: false,
            isVerified: true,
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        }),
      });

      try {
        // Expired access token
        const expiredAccess = jwt.sign(
          {
            userId: ADMIN_ID,
            email: ADMIN_EMAIL,
            firstName: 'Admin',
            lastName: 'User',
            isVerified: true,
            sessionId,
            tokenType: 'access',
          },
          TEST_JWT_SECRET,
          { expiresIn: -10 }
        );
        assert.equal(verifyToken(expiredAccess, 'access'), null);
        const expiredReq = makeAuthRequest('http://localhost:3000/api/auth/me', 'GET', {
          cookies: { 'auth-token': expiredAccess },
        });
        assert.equal((await meGET(expiredReq)).status, 401);
        assert.equal((await verifyAdminToken(expiredAccess)).authorized, false);

        // Refresh token presented in auth-token / Bearer slot must be rejected
        const { accessToken, refreshToken } = generateTokens({
          userId: ADMIN_ID,
          email: ADMIN_EMAIL,
          firstName: 'Admin',
          lastName: 'User',
          isVerified: true,
          sessionId,
        });
        assert.equal(verifyToken(refreshToken, 'access'), null);
        const refreshAsAccessReq = makeAuthRequest('http://localhost:3000/api/auth/me', 'GET', {
          headers: { authorization: `Bearer ${refreshToken}` },
        });
        assert.equal((await meGET(refreshAsAccessReq)).status, 401);

        // Active session works
        const activeReq = makeAuthRequest('http://localhost:3000/api/auth/me', 'GET', {
          cookies: { 'auth-token': accessToken },
        });
        const meActiveRes = await meGET(activeReq);
        assert.equal(meActiveRes.status, 200);
        assert.match(meActiveRes.headers.get('cache-control') || '', /no-store/i);
        const meJson = await meActiveRes.json();
        assert.equal(meJson.user.password, undefined);
        assert.equal(meJson.user.verificationToken, undefined);
        assert.equal(meJson.user.isAdmin, true);

        // Once session is revoked, valid unexpired JWT is immediately rejected
        sessionRevoked = true;
        assert.equal(await isSessionActive(sessionId, ADMIN_ID), false);
        assert.equal(await getUserFromToken(activeReq), null);
        assert.equal((await meGET(activeReq)).status, 401);
        const revokedAdmin = await verifyAdminToken(accessToken);
        assert.equal(revokedAdmin.authorized, false);
        if (!revokedAdmin.authorized) {
          assert.equal(revokedAdmin.status, 401);
        }
      } finally {
        (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
        (Session as unknown as { findOne: unknown }).findOne = origSessionFindOne;
        (User as unknown as { findById: unknown }).findById = origUserFindById;
      }
    });
  });

  it('3. Rejects invalid refresh tokens and revokes active session on refresh token reuse detection', async () => {
    await withMockEnv(async () => {
      const sessionId = generateSessionId();
      const origConnect = mongoose.connect;
      const origRateLimitUpsert = RateLimitBucket.findOneAndUpdate;
      const origSessionFindOneAndUpdate = Session.findOneAndUpdate;
      const origSessionFindOne = Session.findOne;
      const origSessionUpdateOne = Session.updateOne;
      const origSessionExists = Session.exists;
      const origUserFindById = User.findById;
      const origUserUpdate = User.findByIdAndUpdate;

      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
        mongoose) as unknown as typeof mongoose.connect;
      (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => ({
        select: () => ({
          lean: async () => ({ count: 1, resetAt: new Date(Date.now() + 60_000) }),
        }),
      });
      (User as unknown as { findById: unknown }).findById = () => ({
        select: () => ({
          lean: async () => ({
            _id: new mongoose.Types.ObjectId(CUSTOMER_ID),
            email: CUSTOMER_EMAIL,
            firstName: 'Test',
            lastName: 'Customer',
            isVerified: true,
          }),
        }),
      });

      let revokedMarked = false;
      let userLoggedOutMarked = false;
      (Session as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => ({
        select: () => ({ lean: async () => null }), // Simulate atomic jti mismatch
      });
      (Session as unknown as { findOne: unknown }).findOne = () => ({
        select: () => ({
          lean: async () => ({
            _id: new mongoose.Types.ObjectId(),
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
            refreshJtiHash: hashTokenIdentifier(generateRefreshTokenId()),
          }),
        }),
      });
      (Session as unknown as { updateOne: unknown }).updateOne = async () => {
        revokedMarked = true;
        return { modifiedCount: 1 };
      };
      (Session as unknown as { exists: unknown }).exists = async () => null;
      (User as unknown as { findByIdAndUpdate: unknown }).findByIdAndUpdate = async () => {
        userLoggedOutMarked = true;
        return null;
      };

      try {
        // Missing cookie -> 401 + no-store
        const missingRes = await refreshPOST(
          makeAuthRequest('http://localhost:3000/api/auth/refresh', 'POST')
        );
        assert.equal(missingRes.status, 401);
        assert.match(missingRes.headers.get('cache-control') || '', /no-store/i);

        // Tampered refresh token -> 401
        assert.equal(verifyRefreshToken('invalid.jwt.token'), null);
        const tamperedRes = await refreshPOST(
          makeAuthRequest('http://localhost:3000/api/auth/refresh', 'POST', {
            cookies: { 'refresh-token': 'invalid.jwt.token' },
          })
        );
        assert.equal(tamperedRes.status, 401);

        // Validly signed stale/reused refresh token triggers reuse detection & revokes session
        const { refreshToken: reusedToken } = generateTokens({
          userId: CUSTOMER_ID,
          email: CUSTOMER_EMAIL,
          firstName: 'Test',
          lastName: 'Customer',
          isVerified: true,
          sessionId,
        });
        const reuseRes = await refreshPOST(
          makeAuthRequest('http://localhost:3000/api/auth/refresh', 'POST', {
            cookies: { 'refresh-token': reusedToken },
          })
        );
        assert.equal(reuseRes.status, 401);
        assert.equal(revokedMarked, true);
        assert.equal(userLoggedOutMarked, true);
      } finally {
        (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
        (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate =
          origRateLimitUpsert;
        (Session as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate =
          origSessionFindOneAndUpdate;
        (Session as unknown as { findOne: unknown }).findOne = origSessionFindOne;
        (Session as unknown as { updateOne: unknown }).updateOne = origSessionUpdateOne;
        (Session as unknown as { exists: unknown }).exists = origSessionExists;
        (User as unknown as { findById: unknown }).findById = origUserFindById;
        (User as unknown as { findByIdAndUpdate: unknown }).findByIdAndUpdate = origUserUpdate;
      }
    });
  });

  it('4. Enforces server-side admin vs customer separation across protected admin APIs', async () => {
    await withMockEnv(async () => {
      const sessionId = generateSessionId();
      const origConnect = mongoose.connect;
      const origSessionFindOne = Session.findOne;
      const origUserFindById = User.findById;

      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
        mongoose) as unknown as typeof mongoose.connect;
      (Session as unknown as { findOne: unknown }).findOne = () => ({
        select: () => ({ lean: async () => ({ _id: new mongoose.Types.ObjectId() }) }),
      });
      (User as unknown as { findById: unknown }).findById = () => ({
        select: () => ({
          lean: async () => ({
            _id: new mongoose.Types.ObjectId(CUSTOMER_ID),
            email: CUSTOMER_EMAIL,
            firstName: 'Regular',
            lastName: 'User',
            isVerified: true,
          }),
        }),
      });

      try {
        assert.equal(isAdminEmail(ADMIN_EMAIL), true);
        assert.equal(isAdminEmail(CUSTOMER_EMAIL), false);

        // Unauthenticated requests -> 401
        const unauthPayments = await adminPaymentsGET(
          makeAuthRequest('http://localhost:3000/api/razorpay/Payments', 'GET')
        );
        const unauthUsers = await adminUsersGET(
          makeAuthRequest('http://localhost:3000/api/auth/Users', 'GET')
        );
        const unauthAnalytics = await adminAnalyticsGET(
          makeAuthRequest('http://localhost:3000/api/admin/analytics', 'GET')
        );
        assert.equal(unauthPayments.status, 401);
        assert.equal(unauthUsers.status, 401);
        assert.equal(unauthAnalytics.status, 401);

        // Authenticated normal customer attempting admin APIs -> 403 Forbidden
        const { accessToken: customerAccess } = generateTokens({
          userId: CUSTOMER_ID,
          email: CUSTOMER_EMAIL,
          firstName: 'Regular',
          lastName: 'User',
          isVerified: true,
          sessionId,
        });

        const adminCheck = await requireAdmin(
          makeAuthRequest('http://localhost:3000/api/auth/Users', 'GET', {
            cookies: { 'auth-token': customerAccess },
          })
        );
        assert.equal(adminCheck.authorized, false);
        if (!adminCheck.authorized) {
          assert.equal(adminCheck.response.status, 403);
        }

        const custPayments = await adminPaymentsGET(
          makeAuthRequest('http://localhost:3000/api/razorpay/Payments', 'GET', {
            cookies: { 'auth-token': customerAccess },
          })
        );
        const custUsers = await adminUsersGET(
          makeAuthRequest('http://localhost:3000/api/auth/Users', 'GET', {
            cookies: { 'auth-token': customerAccess },
          })
        );
        const custAnalytics = await adminAnalyticsGET(
          makeAuthRequest('http://localhost:3000/api/admin/analytics', 'GET', {
            cookies: { 'auth-token': customerAccess },
          })
        );
        assert.equal(custPayments.status, 403);
        assert.equal(custUsers.status, 403);
        assert.equal(custAnalytics.status, 403);
      } finally {
        (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
        (Session as unknown as { findOne: unknown }).findOne = origSessionFindOne;
        (User as unknown as { findById: unknown }).findById = origUserFindById;
      }
    });
  });

  it('5. Enforces rate limits (429) and fail-closed errors (503) on login, signup, and refresh endpoints', async () => {
    await withMockEnv(async () => {
      const origConnect = mongoose.connect;
      const origRateLimitUpsert = RateLimitBucket.findOneAndUpdate;

      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
        mongoose) as unknown as typeof mongoose.connect;

      let rateStoreShouldThrow = false;
      const seenNamespaces: string[] = [];
      (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = (
        _query: unknown,
        updatePipeline: Array<{ $set?: { namespace?: string } }>
      ) => {
        const ns = updatePipeline?.[0]?.$set?.namespace || '';
        seenNamespaces.push(ns);
        return {
          select: () => ({
            lean: async () => {
              if (rateStoreShouldThrow) {
                throw new Error('rate store down');
              }
              return { count: 999, resetAt: new Date(Date.now() + 60_000) };
            },
          }),
        };
      };

      const loggedErrors: string[] = [];
      const origConsoleError = console.error;
      console.error = (...args: unknown[]) => {
        loggedErrors.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      };

      try {
        // Spoofed x-forwarded-for is ignored when TRUST_PROXY is unset; valid user refresh uses REFRESH_USER
        const sessionId = generateSessionId();
        const { refreshToken } = generateTokens({
          userId: CUSTOMER_ID,
          email: CUSTOMER_EMAIL,
          firstName: 'Test',
          lastName: 'Customer',
          isVerified: true,
          sessionId,
        });

        const refresh429 = await refreshPOST(
          makeAuthRequest('http://localhost:3000/api/auth/refresh', 'POST', {
            headers: { 'x-forwarded-for': '203.0.113.99' },
            cookies: { 'refresh-token': refreshToken },
          })
        );
        assert.equal(refresh429.status, 429);
        assert.ok(seenNamespaces.includes('auth-refresh-user'));

        const login429 = await loginPOST(
          makeAuthRequest('http://localhost:3000/api/auth/login', 'POST', {
            body: JSON.stringify({ email: CUSTOMER_EMAIL, password: 'Password123' }),
          })
        );
        assert.equal(login429.status, 429);

        const signup429 = await signupPOST(
          makeAuthRequest('http://localhost:3000/api/auth/signup', 'POST', {
            body: JSON.stringify({
              firstName: 'Jane',
              lastName: 'Doe',
              email: CUSTOMER_EMAIL,
              password: 'Password123',
              confirmPassword: 'Password123',
              agreeToTerms: true,
            }),
          })
        );
        assert.equal(signup429.status, 429);

        // Fail-closed 503 when rate store errors
        rateStoreShouldThrow = true;
        const login503 = await loginPOST(
          makeAuthRequest('http://localhost:3000/api/auth/login', 'POST', {
            body: JSON.stringify({ email: CUSTOMER_EMAIL, password: 'Password123' }),
          })
        );
        assert.equal(login503.status, 503);
        assert.equal(loggedErrors.join('\n').includes('Password123'), false);
      } finally {
        console.error = origConsoleError;
        (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
        (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate =
          origRateLimitUpsert;
      }
    });
  });

  it('6. Redacts raw errors and secrets from auth route catch logs and sets no-store on logout', async () => {
    await withMockEnv(async () => {
      const origConnect = mongoose.connect;
      const origRateLimitUpsert = RateLimitBucket.findOneAndUpdate;
      const origSessionUpdate = Session.updateOne;
      const origSessionExists = Session.exists;

      const logged: string[] = [];
      const origError = console.error;
      console.error = (...args: unknown[]) => {
        logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      };

      const secretError = Object.assign(
        new Error('DB failure mongodb+srv://admin:SuperSecretDbPw@cluster.local/db Bearer leaked_jwt'),
        { code: 'ECONNREFUSED', headers: { authorization: 'Bearer leaked_header_secret' } }
      );

      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
        mongoose) as unknown as typeof mongoose.connect;
      (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => ({
        select: () => ({
          lean: async () => ({ count: 1, resetAt: new Date(Date.now() + 60_000) }),
        }),
      });
      (Session as unknown as { updateOne: unknown }).updateOne = async () => {
        throw secretError;
      };
      (Session as unknown as { exists: unknown }).exists = async () => null;

      try {
        const sessionId = generateSessionId();
        const { accessToken } = generateTokens({
          userId: ADMIN_ID,
          email: ADMIN_EMAIL,
          firstName: 'Admin',
          lastName: 'User',
          isVerified: true,
          sessionId,
        });

        const logoutRes = await logoutPOST(
          makeAuthRequest('http://localhost:3000/api/auth/logout', 'POST', {
            cookies: { 'auth-token': accessToken },
          })
        );
        assert.equal(logoutRes.status, 200);
        assert.match(logoutRes.headers.get('cache-control') || '', /no-store/i);

        const combined = logged.join('\n');
        assert.ok(combined.length > 0);
        assert.equal(combined.includes('SuperSecretDbPw'), false);
        assert.equal(combined.includes('leaked_jwt'), false);
        assert.equal(combined.includes('leaked_header_secret'), false);
      } finally {
        console.error = origError;
        (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
        (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate =
          origRateLimitUpsert;
        (Session as unknown as { updateOne: unknown }).updateOne = origSessionUpdate;
        (Session as unknown as { exists: unknown }).exists = origSessionExists;
      }
    });
  });

  it('7. Verifies bcrypt hashing, password validation parity, and static duplicate-index/recovery state', async () => {
    const hash = await hashPassword('StrongPass123');
    assert.ok(hash.startsWith('$2'));
    assert.notEqual(hash, 'StrongPass123');
    assert.equal(await verifyPassword('StrongPass123', hash), true);
    assert.equal(await verifyPassword('WrongPass123', hash), false);

    assert.equal(validatePasswordComplexity('weak').valid, false);
    assert.equal(validatePasswordComplexity('A'.repeat(73) + 'a1').valid, false);
    assert.equal(validatePasswordComplexity('ValidPass9').valid, true);

    assert.ok(
      validateSignupData({
        firstName: 'Jane',
        lastName: 'Doe',
        email: CUSTOMER_EMAIL,
        password: 'weak',
        confirmPassword: 'weak',
      }).length > 0
    );
    assert.equal(
      validateLoginData({ email: CUSTOMER_EMAIL, password: 'ValidPass9', rememberMe: false }).length,
      0
    );

    // Confirm unique: true is preserved on email while redundant UserSchema.index({ email: 1 }) is removed
    const userModelSource = fs.readFileSync(path.join(ROOT, 'models', 'User.ts'), 'utf8');
    assert.match(userModelSource, /unique:\s*true/);
    assert.doesNotMatch(userModelSource, /UserSchema\.index\(\{\s*email:\s*1\s*\}\)/);
  });
});
