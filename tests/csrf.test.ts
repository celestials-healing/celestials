import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import {
  enforceCsrfProtection,
  parseRefererOrigin,
  parseStrictOriginHeader,
  validateCsrfRequest,
} from '../lib/csrf';
import { POST as loginPOST } from '../app/api/auth/login/route';
import { POST as signupPOST } from '../app/api/auth/signup/route';
import { POST as logoutPOST } from '../app/api/auth/logout/route';
import { POST as refreshPOST } from '../app/api/auth/refresh/route';
import {
  DELETE as contactDELETE,
  GET as contactByIdGET,
  PATCH as contactPATCH,
} from '../app/api/Contact/[id]/route';
import {
  handleAddCourse,
  handleAddProduct,
  handleDeleteCourse,
  handleDeleteProduct,
  handleUpdateCourse,
  handleUpdateProduct,
} from '../lib/catalogue-handlers';
import { handleCreateRazorpayOrder } from '../lib/razorpay-order';
import {
  handleVerifyRazorpayPayment,
  settleVerifiedRazorpayPayment,
} from '../lib/razorpay-verify';
import { handleAdminReconcilePayments } from '../lib/razorpay-reconcile';
import { handleRazorpayWebhook } from '../lib/razorpay-webhook';

function makeRequest(
  url: string,
  method: string,
  headers?: Record<string, string>,
  body?: string
): NextRequest {
  return new NextRequest(url, {
    method,
    headers,
    body,
  });
}

const DEV_ENV = {
  NODE_ENV: 'development',
} as unknown as NodeJS.ProcessEnv;

const PROD_ENV = {
  NODE_ENV: 'production',
  NEXT_PUBLIC_SITE_URL: 'https://celestials-prod.example.com',
  CSRF_ALLOWED_ORIGINS: 'https://www.celestials-prod.example.com',
} as unknown as NodeJS.ProcessEnv;

describe('CSRF Protection Helper & Protected API Routes', () => {
  it('allows valid same-origin requests in development and configured production origins', () => {
    const devReq = makeRequest('http://localhost:3000/api/auth/logout', 'POST', {
      origin: 'http://localhost:3000',
      cookie: 'auth-token=abc',
    });
    const devRes = validateCsrfRequest(devReq, { env: DEV_ENV });
    assert.deepEqual(devRes, { ok: true, reason: 'same-origin' });

    const prodApex = makeRequest('https://celestials-prod.example.com/api/razorpay/order', 'POST', {
      origin: 'https://celestials-prod.example.com',
      cookie: 'auth-token=abc',
    });
    assert.deepEqual(validateCsrfRequest(prodApex, { env: PROD_ENV }), {
      ok: true,
      reason: 'same-origin',
    });

    const prodWww = makeRequest('https://www.celestials-prod.example.com/api/razorpay/order', 'POST', {
      origin: 'https://www.celestials-prod.example.com',
      cookie: 'auth-token=abc',
    });
    assert.deepEqual(validateCsrfRequest(prodWww, { env: PROD_ENV }), {
      ok: true,
      reason: 'same-origin',
    });
  });

  it('rejects untrusted origins, scheme/port mismatches, and empty production config', () => {
    const crossOrigin = makeRequest('https://celestials-prod.example.com/api/products/add', 'POST', {
      origin: 'https://evil.example',
      cookie: 'auth-token=abc',
    });
    const blocked = enforceCsrfProtection(crossOrigin, { env: PROD_ENV });
    assert.equal(blocked?.status, 403);

    const schemeMismatch = makeRequest('https://celestials-prod.example.com/api/products/add', 'POST', {
      origin: 'http://celestials-prod.example.com',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(schemeMismatch, { env: PROD_ENV })?.status, 403);

    const portMismatch = makeRequest('http://localhost:3000/api/products/add', 'POST', {
      origin: 'http://localhost:3001',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(portMismatch, { env: DEV_ENV })?.status, 403);

    // Production without NEXT_PUBLIC_SITE_URL / CSRF_ALLOWED_ORIGINS / TRUST_PROXY fails closed
    const emptyProdEnv = { NODE_ENV: 'production' } as unknown as NodeJS.ProcessEnv;
    const prodNoConfig = makeRequest('https://anything.example.com/api/auth/logout', 'POST', {
      origin: 'https://anything.example.com',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(prodNoConfig, { env: emptyProdEnv })?.status, 403);
  });

  it('rejects Origin: null and malformed Origin or Referer headers', () => {
    assert.equal(parseStrictOriginHeader('null'), null);
    assert.equal(parseStrictOriginHeader(''), null);
    assert.equal(parseStrictOriginHeader('https://localhost:3000/path'), null);
    assert.equal(parseStrictOriginHeader('https://localhost:3000/'), null);
    assert.equal(parseStrictOriginHeader('https://user:pass@localhost:3000'), null);
    assert.equal(parseStrictOriginHeader('https://localhost:3000, https://evil.com'), null);
    assert.equal(parseRefererOrigin('javascript:alert(1)'), null);
    assert.equal(parseRefererOrigin('https://user:pass@localhost:3000/admin'), null);

    // Origin: null must be rejected even if Referer happens to look valid
    const nullOriginWithGoodReferer = makeRequest('http://localhost:3000/api/auth/logout', 'POST', {
      origin: 'null',
      referer: 'http://localhost:3000/',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(nullOriginWithGoodReferer, { env: DEV_ENV })?.status, 403);

    const malformedReferer = makeRequest('http://localhost:3000/api/auth/logout', 'POST', {
      referer: 'not-a-valid-url',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(malformedReferer, { env: DEV_ENV })?.status, 403);
  });

  it('supports valid Referer fallback when Origin is absent, and rejects missing Origin + Referer', () => {
    const validReferer = makeRequest('https://celestials-prod.example.com/api/Contact/123', 'PATCH', {
      referer: 'https://celestials-prod.example.com/admin/message',
      cookie: 'auth-token=abc',
    });
    assert.deepEqual(validateCsrfRequest(validReferer, { env: PROD_ENV }), {
      ok: true,
      reason: 'referer-fallback',
    });

    const invalidReferer = makeRequest('https://celestials-prod.example.com/api/Contact/123', 'PATCH', {
      referer: 'https://evil.example/admin',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(invalidReferer, { env: PROD_ENV })?.status, 403);

    const missingBoth = makeRequest('http://localhost:3000/api/auth/logout', 'POST', {
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(missingBoth, { env: DEV_ENV })?.status, 403);
  });

  it('rejects subdomain and suffix spoofing with exact origin matching', () => {
    const spoofCases = [
      'https://evil.celestials-prod.example.com',
      'https://celestials-prod.example.com.evil.com',
      'https://notcelestials-prod.example.com',
      'https://evil-www.celestials-prod.example.com',
    ];

    for (const origin of spoofCases) {
      const req = makeRequest('https://celestials-prod.example.com/api/razorpay/order', 'POST', {
        origin,
        cookie: 'auth-token=abc',
      });
      assert.equal(
        enforceCsrfProtection(req, { env: PROD_ENV })?.status,
        403,
        `Expected spoofed origin ${origin} to be rejected`
      );
    }
  });

  it('ignores untrusted Host and X-Forwarded-Host headers unless TRUST_PROXY explicitly permits them', () => {
    const spoofedHostInDev = makeRequest('http://localhost:3000/api/products/add', 'POST', {
      host: 'attacker.example',
      'x-forwarded-host': 'attacker.example',
      'x-forwarded-proto': 'https',
      origin: 'https://attacker.example',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(spoofedHostInDev, { env: DEV_ENV })?.status, 403);

    const spoofedForwardedInProd = makeRequest('https://app.internal/api/products/add', 'POST', {
      'x-forwarded-host': 'attacker.example',
      'x-forwarded-proto': 'https',
      origin: 'https://attacker.example',
      cookie: 'auth-token=abc',
    });
    assert.equal(enforceCsrfProtection(spoofedForwardedInProd, { env: PROD_ENV })?.status, 403);

    // Explicitly trusted proxy resolves legitimate rightmost forwarded host/proto
    const trustedProxyEnv = {
      NODE_ENV: 'production',
      TRUST_PROXY: 'vercel',
      TRUSTED_PROXY_HOPS: '1',
    } as unknown as NodeJS.ProcessEnv;

    const validProxied = makeRequest('http://127.0.0.1:3000/api/products/add', 'POST', {
      'x-forwarded-host': 'spoofed.example, deploy-preview.vercel.app',
      'x-forwarded-proto': 'http, https',
      origin: 'https://deploy-preview.vercel.app',
      cookie: 'auth-token=abc',
    });
    assert.deepEqual(validateCsrfRequest(validProxied, { env: trustedProxyEnv }), {
      ok: true,
      reason: 'same-origin',
    });

    const leftmostSpoofBlocked = makeRequest('http://127.0.0.1:3000/api/products/add', 'POST', {
      'x-forwarded-host': 'spoofed.example, deploy-preview.vercel.app',
      'x-forwarded-proto': 'http, https',
      origin: 'http://spoofed.example',
      cookie: 'auth-token=abc',
    });
    assert.equal(
      enforceCsrfProtection(leftmostSpoofBlocked, { env: trustedProxyEnv })?.status,
      403
    );
  });

  it('requires CSRF validation when cookies accompany Bearer, while permitting pure programmatic Bearer', () => {
    const cookiePlusBearerNoOrigin = makeRequest('http://localhost:3000/api/razorpay/order', 'POST', {
      authorization: 'Bearer header-token',
      cookie: 'auth-token=cookie-token',
    });
    assert.equal(enforceCsrfProtection(cookiePlusBearerNoOrigin, { env: DEV_ENV })?.status, 403);

    const cookiePlusBearerBadOrigin = makeRequest('http://localhost:3000/api/razorpay/order', 'POST', {
      authorization: 'Bearer header-token',
      cookie: 'refresh-token=cookie-token',
      origin: 'https://evil.example',
    });
    assert.equal(enforceCsrfProtection(cookiePlusBearerBadOrigin, { env: DEV_ENV })?.status, 403);

    const pureBearerNoCookies = makeRequest('http://localhost:3000/api/razorpay/order', 'POST', {
      authorization: 'Bearer api-client-token',
    });
    assert.deepEqual(validateCsrfRequest(pureBearerNoCookies, { env: DEV_ENV }), {
      ok: true,
      reason: 'bearer-non-browser',
    });

    // Pure Bearer does NOT bypass origin validation when explicitly disabled (login, signup, refresh)
    assert.equal(
      enforceCsrfProtection(pureBearerNoCookies, {
        env: DEV_ENV,
        allowBearerWithoutCookies: false,
      })?.status,
      403
    );
  });

  it('enforces CSRF validation across all 13 cookie-auth routes plus login and signup', async () => {
    const crossHeaders = {
      origin: 'https://attacker.example',
      cookie: 'auth-token=fake; refresh-token=fake',
      'content-type': 'application/json',
    };
    const missingOriginHeaders = {
      cookie: 'auth-token=fake; refresh-token=fake',
      'content-type': 'application/json',
    };

    const contactContext = { params: Promise.resolve({ id: '507f1f77bcf86cd799439011' }) };

    const checks: Array<{ name: string; run: () => Promise<Response> }> = [
      {
        name: 'POST /api/auth/login (cross-origin)',
        run: () => loginPOST(makeRequest('http://localhost:3000/api/auth/login', 'POST', crossHeaders, '{}')),
      },
      {
        name: 'POST /api/auth/signup (missing origin + Bearer bypass disabled)',
        run: () =>
          signupPOST(
            makeRequest(
              'http://localhost:3000/api/auth/signup',
              'POST',
              { authorization: 'Bearer test', 'content-type': 'application/json' },
              '{}'
            )
          ),
      },
      {
        name: 'POST /api/auth/logout (cross-origin)',
        run: () => logoutPOST(makeRequest('http://localhost:3000/api/auth/logout', 'POST', crossHeaders)),
      },
      {
        name: 'POST /api/auth/refresh (missing origin)',
        run: () =>
          refreshPOST(makeRequest('http://localhost:3000/api/auth/refresh', 'POST', missingOriginHeaders)),
      },
      {
        name: 'PATCH /api/Contact/[id] (cross-origin)',
        run: () =>
          contactPATCH(
            makeRequest('http://localhost:3000/api/Contact/507f1f77bcf86cd799439011', 'PATCH', crossHeaders, '{}'),
            contactContext
          ),
      },
      {
        name: 'DELETE /api/Contact/[id] (missing origin)',
        run: () =>
          contactDELETE(
            makeRequest(
              'http://localhost:3000/api/Contact/507f1f77bcf86cd799439011',
              'DELETE',
              missingOriginHeaders
            ),
            contactContext
          ),
      },
      {
        name: 'POST /api/products/add (cross-origin)',
        run: () =>
          handleAddProduct(makeRequest('http://localhost:3000/api/products/add', 'POST', crossHeaders, '{}')),
      },
      {
        name: 'PATCH /api/products/[id] (cross-origin)',
        run: () =>
          handleUpdateProduct(
            makeRequest('http://localhost:3000/api/products/507f1f77bcf86cd799439011', 'PATCH', crossHeaders, '{}'),
            '507f1f77bcf86cd799439011'
          ),
      },
      {
        name: 'DELETE /api/products/[id] (missing origin)',
        run: () =>
          handleDeleteProduct(
            makeRequest(
              'http://localhost:3000/api/products/507f1f77bcf86cd799439011',
              'DELETE',
              missingOriginHeaders
            ),
            '507f1f77bcf86cd799439011'
          ),
      },
      {
        name: 'POST /api/courses/add (cross-origin)',
        run: () =>
          handleAddCourse(makeRequest('http://localhost:3000/api/courses/add', 'POST', crossHeaders, '{}')),
      },
      {
        name: 'PATCH /api/courses/[id] (cross-origin)',
        run: () =>
          handleUpdateCourse(
            makeRequest('http://localhost:3000/api/courses/507f1f77bcf86cd799439011', 'PATCH', crossHeaders, '{}'),
            '507f1f77bcf86cd799439011'
          ),
      },
      {
        name: 'DELETE /api/courses/[id] (missing origin)',
        run: () =>
          handleDeleteCourse(
            makeRequest(
              'http://localhost:3000/api/courses/507f1f77bcf86cd799439011',
              'DELETE',
              missingOriginHeaders
            ),
            '507f1f77bcf86cd799439011'
          ),
      },
      {
        name: 'POST /api/razorpay/order (cross-origin)',
        run: () =>
          handleCreateRazorpayOrder(
            makeRequest('http://localhost:3000/api/razorpay/order', 'POST', crossHeaders, '{}')
          ),
      },
      {
        name: 'POST /api/razorpay/verify (cross-origin)',
        run: () =>
          handleVerifyRazorpayPayment(
            makeRequest('http://localhost:3000/api/razorpay/verify', 'POST', crossHeaders, '{}')
          ),
      },
      {
        name: 'POST /api/razorpay/reconcile (cross-origin)',
        run: () =>
          handleAdminReconcilePayments(
            makeRequest('http://localhost:3000/api/razorpay/reconcile', 'POST', crossHeaders, '{}')
          ),
      },
    ];

    for (const entry of checks) {
      const res = await entry.run();
      assert.equal(res.status, 403, `Expected 403 for ${entry.name}, got ${res.status}`);
    }

    // Safe GET requests pass CSRF (reaching normal auth = 401 when unauthenticated)
    const prevAdminEmail = process.env.ADMIN_EMAIL;
    const prevJwtSecret = process.env.JWT_SECRET;
    process.env.ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin-csrf@example.com';
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'csrf_test_secret_123456';
    try {
      const contactGetRes = await contactByIdGET(
        makeRequest('http://localhost:3000/api/Contact/507f1f77bcf86cd799439011', 'GET'),
        contactContext
      );
      assert.equal(contactGetRes.status, 401);
    } finally {
      process.env.ADMIN_EMAIL = prevAdminEmail;
      process.env.JWT_SECRET = prevJwtSecret;
    }
  });

  it('enforces origin validation on public contact POST and preserves Razorpay webhook exclusion + shared settlement', async () => {
    // 1. Public Contact POST rejects missing/cross-origin (403) and allows valid same-origin through to handler
    const { POST: contactPOST } = await import('../app/api/Contact/route');
    const missingOriginContactRes = await contactPOST(
      makeRequest(
        'http://localhost:3000/api/Contact',
        'POST',
        { 'content-type': 'application/json' },
        '{invalid'
      )
    );
    assert.equal(missingOriginContactRes.status, 403);

    const origConnect = mongoose.connect;
    (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () => {
      throw new Error('mock-no-db');
    }) as typeof mongoose.connect;
    try {
      const contactRes = await contactPOST(
        makeRequest(
          'http://localhost:3000/api/Contact',
          'POST',
          { 'content-type': 'application/json', origin: 'http://localhost:3000' },
          '{invalid'
        )
      );
      assert.notEqual(contactRes.status, 403);
    } finally {
      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
    }

    // 3. Razorpay webhook with NO Origin/Referer succeeds with valid HMAC signature
    const secret = 'whsec_test_csrf_exclusion';
    const payload = JSON.stringify({
      event: 'order.paid',
      payload: {
        payment: { entity: { id: 'pay_csrf_1', order_id: 'order_csrf_1' } },
      },
    });
    const sig = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');

    let settled = false;
    const webhookReq = makeRequest(
      'http://localhost:3000/api/razorpay/webhook',
      'POST',
      {
        'content-type': 'application/json',
        'x-razorpay-signature': sig,
        'x-razorpay-event-id': 'evt_csrf_1',
      },
      payload
    );
    const webhookRes = await handleRazorpayWebhook(webhookReq, {
      getWebhookSecret: () => secret,
      connectDb: async () => undefined,
      findWebhookEventByEventId: async () => null,
      settlePayment: async () => {
        settled = true;
        return {
          ok: true,
          status: 200,
          payment: {
            orderId: 'order_csrf_1',
            paymentId: 'pay_csrf_1',
            amount: 100,
            userEmail: 'u@example.com',
            userName: 'User',
            status: 'SUCCESS',
          },
          paymentOrder: null,
          alreadySettled: false,
        };
      },
      saveWebhookEvent: async (input) => ({ ...input }),
    });
    assert.equal(webhookRes.status, 200);
    assert.equal(settled, true);

    // 4. Shared settleVerifiedRazorpayPayment has no browser Origin dependency
    const settleResult = await settleVerifiedRazorpayPayment(
      { orderId: 'bad id', paymentId: 'pay_1' },
      { getRazorpayCredentials: () => ({ keyId: 'k', keySecret: 's' }) }
    );
    assert.equal(settleResult.status, 400);
  });
});
