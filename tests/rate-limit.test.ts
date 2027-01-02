import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';

const TEMP_DB_NAME = `celestials_temp_test_b5d_${process.pid}_${Date.now()}`;
const TEMP_MONGO_URI = `mongodb://127.0.0.1:27017/${TEMP_DB_NAME}`;

process.env.MONGODB_URI = TEMP_MONGO_URI;
process.env.JWT_SECRET = 'batch5d_rate_limit_test_secret_key_123456';
process.env.ADMIN_EMAIL = 'admin-rl@example.com';

const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function extractCookieMap(res: Response): Record<string, string> {
  const map: Record<string, string> = {};
  const headerBag = res.headers as unknown as { getSetCookie?: () => string[] };
  const setCookies =
    typeof headerBag.getSetCookie === 'function'
      ? headerBag.getSetCookie()
      : [res.headers.get('set-cookie') || ''].filter(Boolean);

  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (val) map[name] = val;
    }
  }
  return map;
}

function makeCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  options?: {
    cookies?: Record<string, string>;
    headers?: Record<string, string>;
    rawBody?: string;
  }
): NextRequest {
  const headers: Record<string, string> = {
    origin: 'http://localhost:3000',
    ...(options?.headers || {}),
  };
  if (body !== undefined || options?.rawBody !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (options?.cookies && Object.keys(options.cookies).length > 0) {
    headers.cookie = makeCookieHeader(options.cookies);
  }
  return new NextRequest(url, {
    method,
    headers,
    body:
      options?.rawBody !== undefined
        ? options.rawBody
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
  });
}

describe('Batch 5D — Rate Limiting & Abuse Protection', () => {
  let connectToDatabase: typeof import('../lib/mongodb').connectToDatabase;
  let RateLimitBucketModel: typeof import('../models/RateLimitBucket').default;
  let UserModel: typeof import('../models/User').default;
  let SessionModel: typeof import('../models/Session').default;
  let ContactModel: typeof import('../models/Contact').default;
  let PaymentOrderModel: typeof import('../models/PaymentOrder').default;
  let rateLimitMod: typeof import('../lib/rate-limit');
  let signupPOST: typeof import('../app/api/auth/signup/route').POST;
  let loginPOST: typeof import('../app/api/auth/login/route').POST;
  let refreshPOST: typeof import('../app/api/auth/refresh/route').POST;
  let contactPOST: typeof import('../app/api/Contact/route').POST;
  let contactGET: typeof import('../app/api/Contact/route').GET;
  let handleCreateRazorpayOrder: typeof import('../lib/razorpay-order').handleCreateRazorpayOrder;
  let handleAddProduct: typeof import('../lib/catalogue-handlers').handleAddProduct;
  let handleAddCourse: typeof import('../lib/catalogue-handlers').handleAddCourse;

  const originalTrustProxy = process.env.TRUST_PROXY;
  const originalTrustedHops = process.env.TRUSTED_PROXY_HOPS;

  let userCookies: Record<string, string> = {};
  let user2Cookies: Record<string, string> = {};
  let adminCookies: Record<string, string> = {};

  before(async () => {
    const mongodbMod = await import('../lib/mongodb');
    connectToDatabase = mongodbMod.connectToDatabase;
    await connectToDatabase();

    assert.equal(mongoose.connection.name, TEMP_DB_NAME);
    assert.ok(mongoose.connection.name.startsWith('celestials_temp_test_b5d_'));

    RateLimitBucketModel = (await import('../models/RateLimitBucket')).default;
    UserModel = (await import('../models/User')).default;
    SessionModel = (await import('../models/Session')).default;
    ContactModel = (await import('../models/Contact')).default;
    PaymentOrderModel = (await import('../models/PaymentOrder')).default;
    rateLimitMod = await import('../lib/rate-limit');

    await RateLimitBucketModel.createIndexes();
    await SessionModel.createIndexes();
    await ContactModel.createIndexes();
    await PaymentOrderModel.createIndexes();
    await UserModel.collection.createIndex({ email: 1 }, { unique: true, name: 'email_1' });
    await UserModel.init().catch((err: unknown) => {
      const code = (err as { code?: number })?.code;
      if (code !== 86) throw err;
    });

    signupPOST = (await import('../app/api/auth/signup/route')).POST;
    loginPOST = (await import('../app/api/auth/login/route')).POST;
    refreshPOST = (await import('../app/api/auth/refresh/route')).POST;
    contactPOST = (await import('../app/api/Contact/route')).POST;
    contactGET = (await import('../app/api/Contact/route')).GET;
    ({ handleCreateRazorpayOrder } = await import('../lib/razorpay-order'));
    ({ handleAddProduct, handleAddCourse } = await import('../lib/catalogue-handlers'));

    // Bootstrap baseline accounts from isolated synthetic IPs
    process.env.TRUST_PROXY = 'true';
    process.env.TRUSTED_PROXY_HOPS = '1';

    const signupUserRes = await signupPOST(
      jsonReq(
        'http://localhost:3000/api/auth/signup',
        'POST',
        {
          firstName: 'Regular',
          lastName: 'UserOne',
          email: 'user1-rl@example.com',
          password: 'Password123!',
          confirmPassword: 'Password123!',
          agreeToTerms: true,
          subscribeNewsletter: false,
        },
        { headers: { 'x-forwarded-for': '198.51.100.1' } }
      )
    );
    assert.equal(signupUserRes.status, 202);

    const signupUser2Res = await signupPOST(
      jsonReq(
        'http://localhost:3000/api/auth/signup',
        'POST',
        {
          firstName: 'Regular',
          lastName: 'UserTwo',
          email: 'user2-rl@example.com',
          password: 'Password123!',
          confirmPassword: 'Password123!',
          agreeToTerms: true,
        },
        { headers: { 'x-forwarded-for': '198.51.100.2' } }
      )
    );
    assert.equal(signupUser2Res.status, 202);

    const signupAdminRes = await signupPOST(
      jsonReq(
        'http://localhost:3000/api/auth/signup',
        'POST',
        {
          firstName: 'Admin',
          lastName: 'User',
          email: 'admin-rl@example.com',
          password: 'AdminPassword123!',
          confirmPassword: 'AdminPassword123!',
          agreeToTerms: true,
        },
        { headers: { 'x-forwarded-for': '198.51.100.3' } }
      )
    );
    assert.equal(signupAdminRes.status, 202);

    await UserModel.updateMany(
      {
        email: {
          $in: ['user1-rl@example.com', 'user2-rl@example.com', 'admin-rl@example.com'],
        },
      },
      {
        $set: { isVerified: true },
        $unset: { requiresEmailVerification: 1, verificationTokenHash: 1, verificationTokenExpiresAt: 1 },
      }
    );

    const loginUser1Res = await loginPOST(
      jsonReq(
        'http://localhost:3000/api/auth/login',
        'POST',
        { email: 'user1-rl@example.com', password: 'Password123!' },
        { headers: { 'x-forwarded-for': '198.51.100.1' } }
      )
    );
    assert.equal(loginUser1Res.status, 200);
    userCookies = extractCookieMap(loginUser1Res);

    const loginUser2Res = await loginPOST(
      jsonReq(
        'http://localhost:3000/api/auth/login',
        'POST',
        { email: 'user2-rl@example.com', password: 'Password123!' },
        { headers: { 'x-forwarded-for': '198.51.100.2' } }
      )
    );
    assert.equal(loginUser2Res.status, 200);
    user2Cookies = extractCookieMap(loginUser2Res);

    const loginAdminRes = await loginPOST(
      jsonReq(
        'http://localhost:3000/api/auth/login',
        'POST',
        { email: 'admin-rl@example.com', password: 'AdminPassword123!' },
        { headers: { 'x-forwarded-for': '198.51.100.3' } }
      )
    );
    assert.equal(loginAdminRes.status, 200);
    adminCookies = extractCookieMap(loginAdminRes);
  });

  after(async () => {
    if (originalTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = originalTrustProxy;
    }
    if (originalTrustedHops === undefined) {
      delete process.env.TRUSTED_PROXY_HOPS;
    } else {
      process.env.TRUSTED_PROXY_HOPS = originalTrustedHops;
    }

    if (mongoose.connection.readyState === 1 && mongoose.connection.name === TEMP_DB_NAME) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('1. RateLimitBucket indexes, hashed storage, window reset, and 429 headers work properly', async () => {
    const indexes = await RateLimitBucketModel.collection.indexes();
    const keyHashIdx = indexes.find((idx) => idx.key?.keyHash === 1);
    const ttlIdx = indexes.find((idx) => idx.key?.resetAt === 1);
    assert.ok(keyHashIdx?.unique, 'Expected unique index on RateLimitBucket.keyHash');
    assert.equal(ttlIdx?.expireAfterSeconds, 0, 'Expected TTL index (expireAfterSeconds: 0) on resetAt');

    const policy = { namespace: 'unit-core', key: 'ip:203.0.113.50|secret@example.com', max: 3, windowMs: 60_000 };
    const t0 = new Date('2026-12-22T12:00:00.000Z');

    for (let i = 1; i <= 3; i += 1) {
      const res = await rateLimitMod.consumeRateLimit(policy, { now: new Date(t0.getTime() + i * 100) });
      assert.equal(res.allowed, true);
      assert.equal(res.count, i);
      assert.equal(res.remaining, 3 - i);
    }

    const blockedRes = await rateLimitMod.consumeRateLimit(policy, { now: new Date(t0.getTime() + 5000) });
    assert.equal(blockedRes.allowed, false);
    assert.equal(blockedRes.count, 4);
    assert.equal(blockedRes.remaining, 0);
    assert.ok(blockedRes.retryAfterSeconds >= 1 && blockedRes.retryAfterSeconds <= 60);

    const httpBlocked = await rateLimitMod.enforceRateLimits([policy], { now: new Date(t0.getTime() + 6000) });
    assert.ok(httpBlocked);
    assert.equal(httpBlocked.status, 429);
    assert.equal(httpBlocked.headers.get('x-ratelimit-remaining'), '0');
    const retryAfter = Number(httpBlocked.headers.get('retry-after'));
    assert.ok(Number.isFinite(retryAfter) && retryAfter >= 1);

    // Ensure stored document contains only hashed key (no plaintext IP/email)
    const expectedHash = rateLimitMod.hashRateLimitKey(policy.namespace, policy.key);
    assert.match(expectedHash, /^[0-9a-f]{64}$/);
    const bucketDoc = await RateLimitBucketModel.findOne({ keyHash: expectedHash }).lean();
    assert.ok(bucketDoc);
    assert.equal(JSON.stringify(bucketDoc).includes('203.0.113.50'), false);
    assert.equal(JSON.stringify(bucketDoc).includes('secret@example.com'), false);

    // Independent client key is unaffected
    const otherRes = await rateLimitMod.consumeRateLimit(
      { ...policy, key: 'ip:203.0.113.51' },
      { now: new Date(t0.getTime() + 6500) }
    );
    assert.equal(otherRes.allowed, true);
    assert.equal(otherRes.count, 1);

    // Window expiry resets counter cleanly
    const afterExpiry = await rateLimitMod.consumeRateLimit(policy, {
      now: new Date(t0.getTime() + 61_000),
    });
    assert.equal(afterExpiry.allowed, true);
    assert.equal(afterExpiry.count, 1);
    assert.equal(afterExpiry.remaining, 2);
  });

  it('2. Concurrent burst attempts respect strict limit via atomic MongoDB upsert/update', async () => {
    const policy = {
      namespace: 'unit-concurrent',
      key: `concurrent-${Date.now()}`,
      max: 5,
      windowMs: 60_000,
    };
    const now = new Date();
    const results = await Promise.all(
      Array.from({ length: 12 }, () => rateLimitMod.consumeRateLimit(policy, { now }))
    );

    const allowedCount = results.filter((r) => r.allowed).length;
    const blockedCount = results.filter((r) => !r.allowed).length;
    assert.equal(allowedCount, 5, 'Exactly 5 concurrent requests must be allowed');
    assert.equal(blockedCount, 7, 'Remaining 7 concurrent requests must be rejected');
  });

  it('3. Spoofed X-Forwarded-For and X-Real-IP headers cannot bypass client identification', () => {
    delete process.env.TRUST_PROXY;
    delete process.env.TRUSTED_PROXY_HOPS;

    const r1 = jsonReq('http://localhost:3000/api/auth/login', 'POST', {}, {
      headers: {
        'x-forwarded-for': '1.2.3.4',
        'x-real-ip': '5.6.7.8',
        'cf-connecting-ip': '9.10.11.12',
      },
    });
    const r2 = jsonReq('http://localhost:3000/api/auth/login', 'POST', {}, {
      headers: {
        'x-forwarded-for': '100.100.100.100',
        'x-real-ip': '200.200.200.200',
      },
    });
    assert.equal(rateLimitMod.getTrustedClientIp(r1), 'direct:untrusted');
    assert.equal(rateLimitMod.getTrustedClientIp(r2), 'direct:untrusted');

    // With TRUST_PROXY=true (1 hop), prepending attacker-spoofed leftmost IP does not change trusted hop
    process.env.TRUST_PROXY = 'true';
    process.env.TRUSTED_PROXY_HOPS = '1';
    const spoofedChain = jsonReq('http://localhost:3000/api/auth/login', 'POST', {}, {
      headers: { 'x-forwarded-for': '1.1.1.1, 8.8.8.8, 198.51.100.77' },
    });
    const cleanChain = jsonReq('http://localhost:3000/api/auth/login', 'POST', {}, {
      headers: { 'x-forwarded-for': '198.51.100.77' },
    });
    assert.equal(rateLimitMod.getTrustedClientIp(spoofedChain), 'ip:198.51.100.77');
    assert.equal(rateLimitMod.getTrustedClientIp(cleanChain), 'ip:198.51.100.77');

    // Proxy modes for Vercel & Cloudflare
    process.env.TRUST_PROXY = 'vercel';
    const vercelReq = jsonReq('http://localhost:3000/api/auth/login', 'POST', {}, {
      headers: {
        'x-forwarded-for': '1.2.3.4',
        'x-vercel-forwarded-for': '198.51.100.88',
      },
    });
    assert.equal(rateLimitMod.getTrustedClientIp(vercelReq), 'ip:198.51.100.88');

    process.env.TRUST_PROXY = 'cloudflare';
    const cfReq = jsonReq('http://localhost:3000/api/auth/login', 'POST', {}, {
      headers: {
        'x-forwarded-for': '1.2.3.4',
        'cf-connecting-ip': '198.51.100.99',
      },
    });
    assert.equal(rateLimitMod.getTrustedClientIp(cfReq), 'ip:198.51.100.99');

    // Restore TRUST_PROXY='true' for subsequent isolated-IP endpoint tests
    process.env.TRUST_PROXY = 'true';
    process.env.TRUSTED_PROXY_HOPS = '1';
  });

  it('4. Store failure behavior: fail-closed returns safe 503 while failOpen allows through', async () => {
    const failingStoreDeps = {
      connectDb: async () => {},
      incrementBucket: async () => {
        throw new Error('mongodb+srv://internal-secret-host/db connection lost');
      },
    };

    const failClosed = await rateLimitMod.enforceRateLimits(
      [{ namespace: 'fail-test', key: 'k1', max: 5, windowMs: 60_000 }],
      { storeDeps: failingStoreDeps }
    );
    assert.ok(failClosed);
    assert.equal(failClosed.status, 503);
    assert.equal(failClosed.headers.get('retry-after'), '60');
    const bodyText = await failClosed.text();
    assert.equal(bodyText.includes('internal-secret-host'), false);

    const failOpen = await rateLimitMod.enforceRateLimits(
      [{ namespace: 'fail-test', key: 'k1', max: 5, windowMs: 60_000 }],
      { failOpen: true, storeDeps: failingStoreDeps }
    );
    assert.equal(failOpen, null);
  });

  it('5. POST /api/auth/login enforces failed-attempt & IP limits and clears failures on success', async () => {
    const ipHeaders = { 'x-forwarded-for': '198.51.100.10' };

    // 5 failed attempts on user1-rl@example.com return generic 401; 6th returns 429
    for (let i = 1; i <= 5; i += 1) {
      const res = await loginPOST(
        jsonReq(
          'http://localhost:3000/api/auth/login',
          'POST',
          { email: 'user1-rl@example.com', password: 'WrongPassword!' },
          { headers: ipHeaders }
        )
      );
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.equal(data.message, 'Invalid credentials');
    }

    const blockedLogin = await loginPOST(
      jsonReq(
        'http://localhost:3000/api/auth/login',
        'POST',
        { email: 'user1-rl@example.com', password: 'WrongPassword!' },
        { headers: ipHeaders }
      )
    );
    assert.equal(blockedLogin.status, 429);
    assert.ok(Number(blockedLogin.headers.get('retry-after')) >= 1);

    // Same rate-limit behaviour applies for unknown email (preserves anti-enumeration)
    const ipUnknownHeaders = { 'x-forwarded-for': '198.51.100.11' };
    for (let i = 1; i <= 5; i += 1) {
      const res = await loginPOST(
        jsonReq(
          'http://localhost:3000/api/auth/login',
          'POST',
          { email: 'nobody-rl@example.com', password: 'WrongPassword!' },
          { headers: ipUnknownHeaders }
        )
      );
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.equal(data.message, 'Invalid credentials');
    }
    const blockedUnknown = await loginPOST(
      jsonReq(
        'http://localhost:3000/api/auth/login',
        'POST',
        { email: 'nobody-rl@example.com', password: 'WrongPassword!' },
        { headers: ipUnknownHeaders }
      )
    );
    assert.equal(blockedUnknown.status, 429);

    // Successful login after partial failures clears fail counters so user can keep logging in
    const ipSuccessHeaders = { 'x-forwarded-for': '198.51.100.12' };
    for (let i = 1; i <= 4; i += 1) {
      const res = await loginPOST(
        jsonReq(
          'http://localhost:3000/api/auth/login',
          'POST',
          { email: 'user2-rl@example.com', password: 'WrongPassword!' },
          { headers: ipSuccessHeaders }
        )
      );
      assert.equal(res.status, 401);
    }
    const goodLogin = await loginPOST(
      jsonReq(
        'http://localhost:3000/api/auth/login',
        'POST',
        { email: 'user2-rl@example.com', password: 'Password123!' },
        { headers: ipSuccessHeaders }
      )
    );
    assert.equal(goodLogin.status, 200);
    // 2 more failures after success would have exceeded 5 if counters were not cleared
    for (let i = 1; i <= 2; i += 1) {
      const res = await loginPOST(
        jsonReq(
          'http://localhost:3000/api/auth/login',
          'POST',
          { email: 'user2-rl@example.com', password: 'WrongPassword!' },
          { headers: ipSuccessHeaders }
        )
      );
      assert.equal(res.status, 401);
    }

    // LOGIN_IP blocks after 20 requests across distinct emails from one IP
    const ipSprayHeaders = { 'x-forwarded-for': '198.51.100.13' };
    for (let i = 1; i <= 20; i += 1) {
      const res = await loginPOST(
        jsonReq(
          'http://localhost:3000/api/auth/login',
          'POST',
          { email: `spray-${i}@example.com`, password: 'WrongPassword!' },
          { headers: ipSprayHeaders }
        )
      );
      assert.equal(res.status, 401);
    }
    const sprayBlocked = await loginPOST(
      jsonReq(
        'http://localhost:3000/api/auth/login',
        'POST',
        { email: 'spray-21@example.com', password: 'WrongPassword!' },
        { headers: ipSprayHeaders }
      )
    );
    assert.equal(sprayBlocked.status, 429);
  });

  it('6. POST /api/auth/signup enforces SIGNUP_CREATE_IP (20/60m), SIGNUP_EMAIL_TARGET (5/60m), and SIGNUP_BURST_IP (20/15m)', async () => {
    const createHeaders = { 'x-forwarded-for': '198.51.100.20' };
    for (let i = 1; i <= 5; i += 1) {
      const res = await signupPOST(
        jsonReq(
          'http://localhost:3000/api/auth/signup',
          'POST',
          {
            firstName: `Signup${i}`,
            lastName: 'Tester',
            email: 'shared-target@example.com',
            password: 'Password123!',
            confirmPassword: 'Password123!',
            agreeToTerms: true,
          },
          { headers: createHeaders }
        )
      );
      assert.equal(res.status, 202);
    }
    const blockedEmail = await signupPOST(
      jsonReq(
        'http://localhost:3000/api/auth/signup',
        'POST',
        {
          firstName: 'Signup6',
          lastName: 'BlockedEmail',
          email: 'shared-target@example.com',
          password: 'Password123!',
          confirmPassword: 'Password123!',
          agreeToTerms: true,
        },
        { headers: createHeaders }
      )
    );
    assert.equal(blockedEmail.status, 429);
    assert.ok(Number(blockedEmail.headers.get('retry-after')) >= 1);

    // Distinct users sharing one NAT/Wi-Fi IP are not blocked after 5 signups (ceiling raised to 20/60m)
    const sharedWifiHeaders = { 'x-forwarded-for': '198.51.100.22' };
    for (let i = 1; i <= 6; i += 1) {
      const res = await signupPOST(
        jsonReq(
          'http://localhost:3000/api/auth/signup',
          'POST',
          {
            firstName: `Shared${i}`,
            lastName: 'User',
            email: `shared-wifi-${i}@example.com`,
            password: 'Password123!',
            confirmPassword: 'Password123!',
            agreeToTerms: true,
          },
          { headers: sharedWifiHeaders }
        )
      );
      assert.equal(res.status, 202);
    }

    // Burst limit also catches repeated malformed requests on an IP
    const burstHeaders = { 'x-forwarded-for': '198.51.100.21' };
    for (let i = 1; i <= 20; i += 1) {
      const res = await signupPOST(
        jsonReq('http://localhost:3000/api/auth/signup', 'POST', undefined, {
          rawBody: '{bad-json',
          headers: burstHeaders,
        })
      );
      assert.equal(res.status, 400);
    }
    const blockedBurst = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', undefined, {
        rawBody: '{bad-json',
        headers: burstHeaders,
      })
    );
    assert.equal(blockedBurst.status, 429);
  });

  it('7. POST /api/auth/refresh enforces REFRESH_IP (30/15m) while preserving single-use rotation', async () => {
    const ipHeaders = { 'x-forwarded-for': '198.51.100.30' };
    let currentCookies = { ...userCookies };
    const staleRefresh = currentCookies['refresh-token'];

    // First legitimate refresh succeeds and rotates token
    const firstRefresh = await refreshPOST(
      jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
        cookies: currentCookies,
        headers: ipHeaders,
      })
    );
    assert.equal(firstRefresh.status, 200);
    currentCookies = extractCookieMap(firstRefresh);
    assert.notEqual(currentCookies['refresh-token'], staleRefresh);

    // Remaining 29 requests (missing/invalid cookie -> 401 without breaking rotation check) fill the 30-request window
    for (let i = 2; i <= 30; i += 1) {
      const res = await refreshPOST(
        jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
          headers: ipHeaders,
        })
      );
      assert.equal(res.status, 401);
    }

    const blockedRefresh = await refreshPOST(
      jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
        cookies: currentCookies,
        headers: ipHeaders,
      })
    );
    assert.equal(blockedRefresh.status, 429);
    assert.ok(Number(blockedRefresh.headers.get('retry-after')) >= 1);
  });

  it('8. POST /api/Contact enforces CONTACT_SUBMIT_IP (5/15m) while admin GET remains intact', async () => {
    const ipHeaders = { 'x-forwarded-for': '198.51.100.40' };
    for (let i = 1; i <= 5; i += 1) {
      const res = await contactPOST(
        jsonReq(
          'http://localhost:3000/api/Contact',
          'POST',
          {
            name: `Visitor ${i}`,
            email: `visitor${i}@example.com`,
            message: `Inquiry message ${i}`,
          },
          { headers: ipHeaders }
        )
      );
      assert.equal(res.status, 201);
    }

    const blockedContact = await contactPOST(
      jsonReq(
        'http://localhost:3000/api/Contact',
        'POST',
        {
          name: 'Visitor 6',
          email: 'visitor6@example.com',
          message: 'Blocked inquiry',
        },
        { headers: ipHeaders }
      )
    );
    assert.equal(blockedContact.status, 429);

    // Admin GET still succeeds even from same IP; non-admin GET still gets 403
    const adminGetRes = await contactGET(
      jsonReq('http://localhost:3000/api/Contact', 'GET', undefined, {
        cookies: adminCookies,
        headers: ipHeaders,
      })
    );
    assert.equal(adminGetRes.status, 200);

    const userGetRes = await contactGET(
      jsonReq('http://localhost:3000/api/Contact', 'GET', undefined, {
        cookies: user2Cookies,
      })
    );
    assert.equal(userGetRes.status, 403);
  });

  it('9. POST /api/razorpay/order enforces RAZORPAY_ORDER_USER (10/10m) & preserves server pricing', async () => {
    const orderDeps = {
      findServiceByIdentifier: async (id: string) =>
        id === 'reiki-training-reiki-level-1-2'
          ? {
              _id: '507f1f77bcf86cd799439101',
              catalogId: 'reiki-training-reiki-level-1-2',
              title: 'Reiki Level 1 & 2',
              category: 'Reiki',
              pricingMode: 'fixed',
              price: 44000,
              isActive: true,
            }
          : null,
      getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: 'rzp_test_secret' }),
      createGatewayOrder: async (opts: { amount: number; currency: string }) => ({
        id: `order_test_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`,
        amount: opts.amount,
        currency: opts.currency,
      }),
    };

    // Client-supplied pricing fields remain rejected with 400
    const tamperedOrder = await handleCreateRazorpayOrder(
      jsonReq(
        'http://localhost:3000/api/razorpay/order',
        'POST',
        {
          itemType: 'reiki-service',
          itemId: 'reiki-training-reiki-level-1-2',
          amount: 1,
        },
        {
          cookies: adminCookies,
          headers: { 'x-forwarded-for': '198.51.100.51' },
        }
      ),
      orderDeps
    );
    assert.equal(tamperedOrder.status, 400);

    for (let i = 1; i <= 10; i += 1) {
      const res = await handleCreateRazorpayOrder(
        jsonReq(
          'http://localhost:3000/api/razorpay/order',
          'POST',
          {
            itemType: 'reiki-service',
            itemId: 'reiki-training-reiki-level-1-2',
          },
          {
            cookies: user2Cookies,
            headers: { 'x-forwarded-for': '198.51.100.50' },
          }
        ),
        orderDeps
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.amount, 4400000);
    }

    const blockedOrder = await handleCreateRazorpayOrder(
      jsonReq(
        'http://localhost:3000/api/razorpay/order',
        'POST',
        {
          itemType: 'reiki-service',
          itemId: 'reiki-training-reiki-level-1-2',
        },
        {
          cookies: user2Cookies,
          headers: { 'x-forwarded-for': '198.51.100.50' },
        }
      ),
      orderDeps
    );
    assert.equal(blockedOrder.status, 429);
    assert.ok(Number(blockedOrder.headers.get('retry-after')) >= 1);

    // Different user on different IP is not blocked
    const otherUserOrder = await handleCreateRazorpayOrder(
      jsonReq(
        'http://localhost:3000/api/razorpay/order',
        'POST',
        {
          itemType: 'reiki-service',
          itemId: 'reiki-training-reiki-level-1-2',
        },
        {
          cookies: adminCookies,
          headers: { 'x-forwarded-for': '198.51.100.51' },
        }
      ),
      orderDeps
    );
    assert.equal(otherUserOrder.status, 200);
  });

  it('10. Admin upload routes keep 401/403 before rate limit and enforce ADMIN_UPLOAD_USER (20/15m) before Cloudinary', async () => {
    let uploadCalls = 0;

    // 401 & 403 stay intact
    const unauthRes = await handleAddProduct(
      jsonReq('http://localhost:3000/api/products/add', 'POST', { name: 'X' })
    );
    assert.equal(unauthRes.status, 401);

    const nonAdminRes = await handleAddProduct(
      jsonReq(
        'http://localhost:3000/api/products/add',
        'POST',
        { name: 'X' },
        { cookies: user2Cookies }
      )
    );
    assert.equal(nonAdminRes.status, 403);

    // Admin fills the 20-request bucket (10 products, 10 courses), preserving Batch 5C invalid-file check on SVG
    for (let i = 1; i <= 10; i += 1) {
      const prodRes = await handleAddProduct(
        jsonReq(
          'http://localhost:3000/api/products/add',
          'POST',
          {
            name: `Quartz ${i}`,
            description: 'Natural healing crystal',
            price: 500,
            onSale: 'No',
            fields: ['healing'],
            images: [VALID_PNG_DATA_URL],
          },
          { cookies: adminCookies }
        ),
        {
          uploadImages: async () => {
            uploadCalls += 1;
            return [{ secureUrl: `https://res.cloudinary.com/demo/${i}.png`, publicId: `products/${i}` }];
          },
          destroyImages: async () => {},
        }
      );
      assert.equal(prodRes.status, 201);
    }

    for (let i = 11; i <= 20; i += 1) {
      const courseRes = await handleAddCourse(
        jsonReq(
          'http://localhost:3000/api/courses/add',
          'POST',
          {
            title: `Course ${i}`,
            description: 'Healing course description',
            bulletPoints: ['Module 1'],
            originalPrice: 1000,
            discountedPrice: 800,
            fields: ['reiki'],
            images: [VALID_PNG_DATA_URL],
          },
          { cookies: adminCookies }
        ),
        {
          uploadImages: async () => {
            uploadCalls += 1;
            return [{ secureUrl: `https://res.cloudinary.com/demo/c${i}.png`, publicId: `courses/${i}` }];
          },
          destroyImages: async () => {},
        }
      );
      assert.equal(courseRes.status, 201);
    }

    assert.equal(uploadCalls, 20);

    // 21st request hits 429 BEFORE image upload is invoked
    const blockedUpload = await handleAddProduct(
      jsonReq(
        'http://localhost:3000/api/products/add',
        'POST',
        {
          name: 'Quartz 21',
          price: 500,
          onSale: 'No',
          images: [VALID_PNG_DATA_URL],
        },
        { cookies: adminCookies }
      ),
      {
        uploadImages: async () => {
          uploadCalls += 1;
          return [];
        },
      }
    );
    assert.equal(blockedUpload.status, 429);
    assert.equal(uploadCalls, 20, 'Cloudinary upload must not run when rate-limited');
  });
});
