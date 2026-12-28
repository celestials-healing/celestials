import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import RateLimitBucket from '../models/RateLimitBucket';
import type { JWTPayload } from '../lib/auth';
import { POST as loginPOST } from '../app/api/auth/login/route';
import { POST as signupPOST } from '../app/api/auth/signup/route';
import { POST as contactPOST } from '../app/api/Contact/route';
import { PATCH as contactPATCH } from '../app/api/Contact/[id]/route';
import {
  enforceRateLimits,
  getTrustedClientIp,
  isTrustedIpIdentifier,
  RATE_LIMIT_POLICIES,
  type RateLimitStoreDeps,
} from '../lib/rate-limit';
import {
  CATALOG_MAX_JSON_BODY_BYTES,
  DEFAULT_MAX_JSON_BODY_BYTES,
  parseJsonObjectBody,
  readBoundedRequestText,
  sanitizeErrorForLog,
  WEBHOOK_MAX_BODY_BYTES,
} from '../lib/validation';
import { handleCreateRazorpayOrder } from '../lib/razorpay-order';
import {
  handleVerifyRazorpayPayment,
  type NewPaymentInput,
  type RazorpayVerifyDependencies,
} from '../lib/razorpay-verify';
import { handleAdminReconcilePayments } from '../lib/razorpay-reconcile';
import { handleRazorpayWebhook } from '../lib/razorpay-webhook';
import { handleAddProduct } from '../lib/catalogue-handlers';
import { handleCreateAdminService } from '../lib/services';
import nextConfig from '../next.config';

const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID = '507f1f77bcf86cd799439022';
const TEST_SECRET = 'rzp_test_secret_12345';

function sign(orderId: string, paymentId: string): string {
  return crypto.createHmac('sha256', TEST_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
}

function makeAuth(): JWTPayload {
  return {
    userId: USER_ID,
    email: 'user@example.com',
    firstName: 'Test',
    lastName: 'User',
    isVerified: true,
    sessionId: 'c'.repeat(64),
    tokenType: 'access',
  };
}

function makeReq(
  url: string,
  method = 'POST',
  body?: string,
  headers?: Record<string, string>
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(headers ?? {}),
    },
    body,
  });
}

function makeMemoryRateLimitStore(): Partial<RateLimitStoreDeps> {
  const buckets = new Map<string, { count: number; resetAt: Date }>();
  return {
    connectDb: async () => undefined,
    incrementBucket: async (keyHash, _ns, windowMs, now) => {
      const existing = buckets.get(keyHash);
      if (!existing || existing.resetAt <= now) {
        const created = { count: 1, resetAt: new Date(now.getTime() + windowMs) };
        buckets.set(keyHash, created);
        return created;
      }
      existing.count += 1;
      return { count: existing.count, resetAt: existing.resetAt };
    },
  };
}

function makeStreamedOversizedRequest(url: string, payloadBytes: number, spoofedContentLength?: string) {
  const chunk = new Uint8Array(4096).fill(97); // 'a'
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= payloadBytes) {
        controller.close();
        return;
      }
      const remaining = payloadBytes - sent;
      const slice = remaining >= chunk.byteLength ? chunk : chunk.subarray(0, remaining);
      sent += slice.byteLength;
      controller.enqueue(slice);
    },
  });

  const headers = new Headers({
    origin: 'http://localhost:3000',
    'content-type': 'application/json',
  });
  if (spoofedContentLength !== undefined) {
    headers.set('content-length', spoofedContentLength);
  }

  return new NextRequest(url, {
    method: 'POST',
    headers,
    body: stream,
    duplex: 'half',
  } as unknown as ConstructorParameters<typeof NextRequest>[1]);
}

describe('Prompt 1 — Security Hardening & Payment Protection', () => {
  it('1. Razorpay verify & reconcile enforce rate limiting (allowed vs 429)', async () => {
    const storeDeps = makeMemoryRateLimitStore();
    const orderId = 'order_rl_001';
    const paymentId = 'pay_rl_001';
    const signature = sign(orderId, paymentId);

    const verifyDeps: Partial<RazorpayVerifyDependencies> = {
      getUserFromRequest: async () => makeAuth(),
      connectDb: async () => undefined,
      enforceVerifyRateLimit: (_req: NextRequest, uid: string) =>
        enforceRateLimits(
          [{ ...RATE_LIMIT_POLICIES.RAZORPAY_VERIFY_USER, key: uid, max: 2 }],
          { storeDeps, exceededMessage: 'Too many verification attempts.' }
        ),
      findUserById: async () => ({
        _id: USER_ID,
        email: 'user@example.com',
        firstName: 'Test',
        lastName: 'User',
      }),
      getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: TEST_SECRET }),
      fetchRazorpayOrder: async () => ({
        id: orderId,
        amount: 150000,
        currency: 'INR',
        status: 'paid',
        notes: { itemType: 'product', itemId: PRODUCT_ID, userId: USER_ID, userEmail: 'user@example.com' },
      }),
      fetchRazorpayPayment: async () => ({
        id: paymentId,
        order_id: orderId,
        amount: 150000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
      findProductById: async () => ({
        _id: PRODUCT_ID,
        name: 'Crystal',
        onSale: 'No',
        price: 1500,
        priceDrop: 0,
      }),
      findCourseById: async () => null,
      findPaymentByPaymentId: async () => null,
      findPaymentByOrderId: async () => null,
      findPaymentOrderByOrderId: async () => null,
      markPaymentOrderPaid: async () => null,
      saveVerifiedPayment: async (input: NewPaymentInput) => ({ _id: 'pay_1', ...input }),
    };

    const verifyBody = JSON.stringify({
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    });

    const v1 = await handleVerifyRazorpayPayment(
      makeReq('http://localhost:3000/api/razorpay/verify', 'POST', verifyBody),
      verifyDeps
    );
    const v2 = await handleVerifyRazorpayPayment(
      makeReq('http://localhost:3000/api/razorpay/verify', 'POST', verifyBody),
      verifyDeps
    );
    const v3 = await handleVerifyRazorpayPayment(
      makeReq('http://localhost:3000/api/razorpay/verify', 'POST', verifyBody),
      verifyDeps
    );

    assert.equal(v1.status, 200);
    assert.equal(v2.status, 200);
    assert.equal(v3.status, 429);
    assert.ok(Number(v3.headers.get('retry-after')) >= 1);

    // Reconcile endpoint limit
    const reconcileStore = makeMemoryRateLimitStore();
    const reconcileDeps = {
      requireAdminAuth: async () => ({
        authorized: true as const,
        user: {
          id: USER_ID,
          email: 'admin@example.com',
          firstName: 'Admin',
          lastName: 'User',
          isVerified: true,
        },
      }),
      enforceReconcileRateLimit: (_req: NextRequest, aid: string) =>
        enforceRateLimits(
          [{ ...RATE_LIMIT_POLICIES.RAZORPAY_RECONCILE_ADMIN, key: aid, max: 1 }],
          { storeDeps: reconcileStore }
        ),
      getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: TEST_SECRET }),
      connectDb: async () => undefined,
      findPendingPaymentOrders: async () => [],
    };

    const rec1 = await handleAdminReconcilePayments(
      makeReq('http://localhost:3000/api/razorpay/reconcile', 'POST', '{}'),
      reconcileDeps
    );
    const rec2 = await handleAdminReconcilePayments(
      makeReq('http://localhost:3000/api/razorpay/reconcile', 'POST', '{}'),
      reconcileDeps
    );
    assert.equal(rec1.status, 200);
    assert.equal(rec2.status, 429);
  });

  it('2. Gateway & payment error logs sanitize secrets and do not print raw errors', async () => {
    const loggedEntries: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      loggedEntries.push(
        args
          .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
          .join(' ')
      );
    };

    try {
      const secretMsg = `Gateway error secret=${TEST_SECRET} Authorization: Bearer super_secret_jwt mongodb+srv://u:pw@host/db`;
      const errWithHeaders = Object.assign(new Error(secretMsg), {
        statusCode: 502,
        code: 'BAD_GATEWAY',
        headers: { authorization: 'Bearer super_secret_jwt' },
        config: { auth: { username: 'rzp_test_key', password: TEST_SECRET } },
      });

      const res = await handleVerifyRazorpayPayment(
        makeReq(
          'http://localhost:3000/api/razorpay/verify',
          'POST',
          JSON.stringify({
            razorpay_order_id: 'order_s1',
            razorpay_payment_id: 'pay_s1',
            razorpay_signature: sign('order_s1', 'pay_s1'),
          })
        ),
        {
          getUserFromRequest: async () => makeAuth(),
          enforceVerifyRateLimit: async () => null,
          connectDb: async () => undefined,
          findUserById: async () => ({
            _id: USER_ID,
            email: 'user@example.com',
            firstName: 'Test',
            lastName: 'User',
          }),
          getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: TEST_SECRET }),
          fetchRazorpayOrder: async () => {
            throw errWithHeaders;
          },
        }
      );

      assert.equal(res.status, 502);
      const orderErrRes = await handleCreateRazorpayOrder(
        makeReq(
          'http://localhost:3000/api/razorpay/order',
          'POST',
          JSON.stringify({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' })
        ),
        {
          getUserFromRequest: async () => makeAuth(),
          connectDb: async () => undefined,
          enforceOrderRateLimit: async () => null,
          findUserById: async () => ({ _id: USER_ID, email: 'user@example.com' }),
          getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: TEST_SECRET }),
          createGatewayOrder: async () => {
            throw errWithHeaders;
          },
        }
      );
      assert.equal(orderErrRes.status, 500);

      const summary = sanitizeErrorForLog(errWithHeaders);
      assert.equal(summary.statusCode, 502);
      assert.equal(summary.code, 'BAD_GATEWAY');
      assert.equal(JSON.stringify(summary).includes(TEST_SECRET), false);
      assert.equal(JSON.stringify(summary).includes('super_secret_jwt'), false);

      const combinedLogs = loggedEntries.join('\n');
      assert.ok(combinedLogs.length > 0);
      assert.equal(combinedLogs.includes(TEST_SECRET), false);
      assert.equal(combinedLogs.includes('super_secret_jwt'), false);
      assert.equal(combinedLogs.includes('pw@host'), false);
    } finally {
      console.error = origError;
    }
  });

  it('3. Request body size limits return HTTP 413 even when Content-Length is missing or spoofed', async () => {
    const overStandardBytes = DEFAULT_MAX_JSON_BODY_BYTES + 2048;

    const origConnect = mongoose.connect;
    const origFindOneAndUpdate = RateLimitBucket.findOneAndUpdate;
    (mongoose as unknown as { connect: typeof mongoose.connect }).connect = (async () =>
      mongoose) as unknown as typeof mongoose.connect;
    (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => ({
      select: () => ({
        lean: async () => ({
          count: 1,
          resetAt: new Date(Date.now() + 60_000),
        }),
      }),
    });

    try {
      // Missing Content-Length on streamed oversized payload -> 413
      const streamedNoLen = makeStreamedOversizedRequest(
        'http://localhost:3000/api/Contact',
        overStandardBytes
      );
      const contactStreamRes = await contactPOST(streamedNoLen);
      assert.equal(contactStreamRes.status, 413);

      // Spoofed Content-Length ('10') on streamed oversized payload -> 413
      const streamedSpoofed = makeStreamedOversizedRequest(
        'http://localhost:3000/api/auth/login',
        overStandardBytes,
        '10'
      );
      const loginSpoofedRes = await loginPOST(streamedSpoofed);
      assert.equal(loginSpoofedRes.status, 413);

      // Oversized Content-Length header on signup -> 413
      const bigSignupReq = makeReq(
        'http://localhost:3000/api/auth/signup',
        'POST',
        JSON.stringify({ firstName: 'A'.repeat(overStandardBytes) })
      );
      assert.equal((await signupPOST(bigSignupReq)).status, 413);
    } finally {
      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = origConnect;
      (RateLimitBucket as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate =
        origFindOneAndUpdate;
    }

    // Oversized payload on Contact/[id] PATCH & Razorpay endpoints -> 413 (note verify/reconcile/contact/[id] enforce auth cleanly first, test parseJsonObjectBody + handlers directly with auth mocked)
    const verifyOversized = await handleVerifyRazorpayPayment(
      makeStreamedOversizedRequest('http://localhost:3000/api/razorpay/verify', overStandardBytes, '12'),
      {
        getUserFromRequest: async () => makeAuth(),
        enforceVerifyRateLimit: async () => null,
        connectDb: async () => undefined,
        findUserById: async () => ({ _id: USER_ID, email: 'user@example.com' }),
      }
    );
    assert.equal(verifyOversized.status, 413);

    const reconcileOversized = await handleAdminReconcilePayments(
      makeStreamedOversizedRequest(
        'http://localhost:3000/api/razorpay/reconcile',
        overStandardBytes,
        '5'
      ),
      {
        requireAdminAuth: async () => ({
          authorized: true,
          user: {
            id: USER_ID,
            email: 'admin@example.com',
            firstName: 'Admin',
            lastName: 'User',
            isVerified: true,
          },
        }),
        enforceReconcileRateLimit: async () => null,
      }
    );
    assert.equal(reconcileOversized.status, 413);

    // Webhook rejects > 512 KiB with 413 while normal signed webhook passes
    const bigWebhook = makeStreamedOversizedRequest(
      'http://localhost:3000/api/razorpay/webhook',
      WEBHOOK_MAX_BODY_BYTES + 4096,
      '20'
    );
    bigWebhook.headers.set('x-razorpay-signature', 'a'.repeat(64));
    const bigWebhookRes = await handleRazorpayWebhook(bigWebhook, {
      getWebhookSecret: () => TEST_SECRET,
    });
    assert.equal(bigWebhookRes.status, 413);

    // Bounded reader accepts legitimate small JSON cleanly
    const okParsed = await parseJsonObjectBody(
      makeReq('http://localhost:3000/api/test', 'POST', JSON.stringify({ hello: 'world' }))
    );
    assert.equal(okParsed.ok, true);
    const smallRead = await readBoundedRequestText(
      makeReq('http://localhost:3000/api/test', 'POST', '{"ok":true}'),
      { maxBytes: 1024 }
    );
    assert.equal(smallRead.ok, true);
    assert.ok(CATALOG_MAX_JSON_BODY_BYTES > 20 * 1024 * 1024);

    // Suppress unused import lint if contactPATCH imported for route coverage checks
    assert.equal(typeof contactPATCH, 'function');
  });

  it('4. Upload & Services rate limits fail closed (503) instead of failing open', async () => {
    const prodSrc = fs.readFileSync(
      path.join(process.cwd(), 'lib', 'catalogue-handlers.ts'),
      'utf8'
    );
    const svcSrc = fs.readFileSync(path.join(process.cwd(), 'lib', 'services.ts'), 'utf8');
    assert.equal(prodSrc.includes('failOpen: true'), false);
    assert.equal(svcSrc.includes('failOpen: true'), false);

    const failingStore: Partial<RateLimitStoreDeps> = {
      connectDb: async () => undefined,
      incrementBucket: async () => {
        throw new Error('MongoDB timeout');
      },
    };

    const prodFailClosedRes = await handleAddProduct(
      makeReq(
        'http://localhost:3000/api/products/add',
        'POST',
        JSON.stringify({ name: 'Quartz', price: 500 })
      ),
      {
        requireAdminAuth: async () => ({
          authorized: true,
          user: {
            id: USER_ID,
            email: 'admin@example.com',
            firstName: 'Admin',
            lastName: 'User',
            isVerified: true,
          },
        }),
        enforceUploadRateLimit: (_req, uid) =>
          enforceRateLimits([{ ...RATE_LIMIT_POLICIES.ADMIN_UPLOAD_USER, key: uid }], {
            storeDeps: failingStore,
            errorKey: 'error',
          }),
      }
    );
    assert.equal(prodFailClosedRes.status, 503);

    const svcFailClosedRes = await handleCreateAdminService(
      makeReq(
        'http://localhost:3000/api/services',
        'POST',
        JSON.stringify({ title: 'Reiki Session' })
      ),
      {
        requireAdminAuth: async () => ({
          authorized: true,
          user: {
            id: USER_ID,
            email: 'admin@example.com',
            firstName: 'Admin',
            lastName: 'User',
            isVerified: true,
          },
        }),
        enforceMutationRateLimit: (_req, uid) =>
          enforceRateLimits([{ ...RATE_LIMIT_POLICIES.ADMIN_UPLOAD_USER, key: uid }], {
            storeDeps: failingStore,
            errorKey: 'error',
          }),
      }
    );
    assert.equal(svcFailClosedRes.status, 503);
  });

  it('5. Public POST /api/Contact rejects unauthorized/missing origins and Bearer bypasses with 403', async () => {
    const crossOrigin = makeReq(
      'http://localhost:3000/api/Contact',
      'POST',
      JSON.stringify({ name: 'Visitor', email: 'v@example.com', message: 'Hello world message!' }),
      { origin: 'https://evil.example' }
    );
    assert.equal((await contactPOST(crossOrigin)).status, 403);

    const missingOrigin = new NextRequest('http://localhost:3000/api/Contact', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer fake-api-token',
      },
      body: JSON.stringify({ name: 'Visitor', email: 'v@example.com', message: 'Hello world message!' }),
    });
    assert.equal((await contactPOST(missingOrigin)).status, 403);

    // Same-origin passes CSRF (and only hits rate limit storage / next step — mock unreachable DB gives 503 from fail-closed rate limit, never 403 CSRF)
    const sameOrigin = makeReq(
      'http://localhost:3000/api/Contact',
      'POST',
      JSON.stringify({ name: 'Visitor', email: 'v@example.com', message: 'Hello world message!' }),
      { origin: 'http://localhost:3000' }
    );
    const sameRes = await contactPOST(sameOrigin);
    assert.notEqual(sameRes.status, 403);
  });

  it('6. getTrustedClientIp resists header spoofing and parses trusted proxy modes safely', () => {
    const baseReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        'x-forwarded-for': '1.2.3.4, 198.51.100.10',
        forwarded: 'for=9.9.9.9, for="198.51.100.20"',
        'x-real-ip': '203.0.113.5',
        'x-vercel-forwarded-for': '198.51.100.30',
        'cf-connecting-ip': '198.51.100.40',
      },
    });

    // Unset or unknown TRUST_PROXY never trusts forwarding headers
    assert.equal(getTrustedClientIp(baseReq, {} as unknown as NodeJS.ProcessEnv), 'direct:untrusted');
    assert.equal(
      getTrustedClientIp(baseReq, { TRUST_PROXY: 'custom-untrusted' } as unknown as NodeJS.ProcessEnv),
      'direct:untrusted'
    );
    assert.equal(isTrustedIpIdentifier('direct:untrusted'), false);

    // Trusted 1-hop & 2-hop proxy picks right-side hops, ignoring spoofed left hops
    assert.equal(
      getTrustedClientIp(baseReq, { TRUST_PROXY: 'true', TRUSTED_PROXY_HOPS: '1' } as unknown as NodeJS.ProcessEnv),
      'ip:198.51.100.10'
    );
    assert.equal(
      getTrustedClientIp(baseReq, { TRUST_PROXY: 'true', TRUSTED_PROXY_HOPS: '2' } as unknown as NodeJS.ProcessEnv),
      'ip:1.2.3.4'
    );

    // RFC 7239 Forwarded header fallback when X-Forwarded-For is absent
    const rfcReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { forwarded: 'for=1.2.3.4;proto=https, for="[2001:db8::1]:4432"' },
    });
    assert.equal(
      getTrustedClientIp(rfcReq, { TRUST_PROXY: '1', TRUSTED_PROXY_HOPS: '1' } as unknown as NodeJS.ProcessEnv),
      'ip:2001:db8::1'
    );

    // Platform modes ignore unrelated spoofed headers
    assert.equal(
      getTrustedClientIp(baseReq, { TRUST_PROXY: 'vercel' } as unknown as NodeJS.ProcessEnv),
      'ip:198.51.100.30'
    );
    assert.equal(
      getTrustedClientIp(baseReq, { TRUST_PROXY: 'cloudflare' } as unknown as NodeJS.ProcessEnv),
      'ip:198.51.100.40'
    );
    assert.equal(isTrustedIpIdentifier('ip:198.51.100.40'), true);
  });

  it('7. CSP & security headers remain strict without unsafe-eval in production', async () => {
    const envBag = process.env as Record<string, string | undefined>;
    const prevEnv = envBag.NODE_ENV;
    envBag.NODE_ENV = 'production';
    try {
      const rules = await nextConfig.headers!();
      const cspHeader = rules[0].headers.find((h) => h.key === 'Content-Security-Policy')?.value;
      assert.ok(cspHeader);
      assert.equal(cspHeader.includes("'unsafe-eval'"), false);
      assert.ok(cspHeader.includes("object-src 'none'"));
      assert.ok(cspHeader.includes("frame-ancestors 'none'"));
    } finally {
      if (prevEnv === undefined) delete envBag.NODE_ENV;
      else envBag.NODE_ENV = prevEnv;
    }
  });

  it('8. Enforces pre-DB rate limits, mode consistency, no-store headers, and redacted analytics logs across APIs', async () => {
    const { handleGetAdminAnalytics } = await import('../lib/admin-analytics');

    // Rate limits fire before connectDb / findUserById on order & verify
    const orderRateLimitedRes = await handleCreateRazorpayOrder(
      makeReq(
        'http://localhost:3000/api/razorpay/order',
        'POST',
        JSON.stringify({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' })
      ),
      {
        getUserFromRequest: async () => makeAuth(),
        enforceOrderRateLimit: async () =>
          NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 }),
        connectDb: async () => {
          throw new Error('connectDb must not run after rate limit rejection');
        },
        findUserById: async () => {
          throw new Error('findUserById must not run after rate limit rejection');
        },
      }
    );
    assert.equal(orderRateLimitedRes.status, 429);
    assert.match(orderRateLimitedRes.headers.get('cache-control') || '', /no-store/i);

    const verifyRateLimitedRes = await handleVerifyRazorpayPayment(
      makeReq(
        'http://localhost:3000/api/razorpay/verify',
        'POST',
        JSON.stringify({
          razorpay_order_id: 'order_1',
          razorpay_payment_id: 'pay_1',
          razorpay_signature: 'a'.repeat(64),
        })
      ),
      {
        getUserFromRequest: async () => makeAuth(),
        enforceVerifyRateLimit: async () =>
          NextResponse.json({ success: false, message: 'Rate limit exceeded' }, { status: 429 }),
        connectDb: async () => {
          throw new Error('connectDb must not run after rate limit rejection');
        },
        findUserById: async () => {
          throw new Error('findUserById must not run after rate limit rejection');
        },
      }
    );
    assert.equal(verifyRateLimitedRes.status, 429);
    assert.match(verifyRateLimitedRes.headers.get('cache-control') || '', /no-store/i);

    // Mismatched public/server Razorpay key mode fails cleanly before gateway call
    const prevPubKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = 'rzp_live_public_mismatch';
    let gatewayCalled = false;
    try {
      const mismatchRes = await handleCreateRazorpayOrder(
        makeReq(
          'http://localhost:3000/api/razorpay/order',
          'POST',
          JSON.stringify({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' })
        ),
        {
          getUserFromRequest: async () => makeAuth(),
          enforceOrderRateLimit: async () => null,
          connectDb: async () => undefined,
          findUserById: async () => ({ _id: USER_ID, email: 'user@example.com' }),
          getRazorpayCredentials: () => ({ keyId: 'rzp_test_server', keySecret: 'rzp_test_sec' }),
          createGatewayOrder: async () => {
            gatewayCalled = true;
            return { id: 'order_never', amount: 100 };
          },
        }
      );
      assert.equal(mismatchRes.status, 500);
      assert.equal(gatewayCalled, false);
      assert.match(mismatchRes.headers.get('cache-control') || '', /no-store/i);
    } finally {
      if (prevPubKey === undefined) delete process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
      else process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = prevPubKey;
    }

    // Analytics route sets no-store headers and redacts catch error messages
    const analyticsLogs: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      analyticsLogs.push(args.map((a) => String(a)).join(' '));
    };
    try {
      const analyticsErrRes = await handleGetAdminAnalytics(
        new NextRequest('http://localhost:3000/api/admin/analytics'),
        {
          requireAdminAuth: async () => ({
            authorized: true,
            user: {
              id: USER_ID,
              email: 'admin@example.com',
              firstName: 'Admin',
              lastName: 'User',
              isVerified: true,
            },
          }),
          connectDb: async () => {
            throw new Error('mongodb+srv://admin:SuperSecretDb@cluster.local/db');
          },
        }
      );
      assert.equal(analyticsErrRes.status, 500);
      assert.match(analyticsErrRes.headers.get('cache-control') || '', /no-store/i);
      assert.equal(analyticsLogs.join('\n').includes('SuperSecretDb'), false);
    } finally {
      console.error = origError;
    }

    // CheckoutButton validates NEXT_PUBLIC_RAZORPAY_KEY_ID before calling /api/razorpay/order
    const checkoutSrc = fs.readFileSync(
      path.join(process.cwd(), 'app', 'components', 'CheckoutButton.tsx'),
      'utf8'
    );
    const keyIdx = checkoutSrc.indexOf('NEXT_PUBLIC_RAZORPAY_KEY_ID');
    const orderFetchIdx = checkoutSrc.indexOf('"/api/razorpay/order"');
    assert.ok(keyIdx > 0 && orderFetchIdx > keyIdx);
  });
});
