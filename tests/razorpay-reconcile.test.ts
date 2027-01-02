import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose, { type Connection, type Model } from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { PaymentSchema, type IPayment } from '../models/Payment';
import { PaymentOrderSchema, type IPaymentOrder } from '../models/PaymentOrder';
import type {
  PaymentOrderRecordData,
  PaymentRecordData,
  RazorpayVerifyDependencies,
} from '../lib/razorpay-verify';
import {
  handleAdminReconcilePayments,
  MAX_RECONCILE_BATCH_SIZE,
  type ReconcileDependencies,
} from '../lib/razorpay-reconcile';
import { handleCronReconcilePayments } from '../lib/cron-reconcile';
import {
  verifyPaymentWithRecovery,
  type CheckoutVerifyPayload,
} from '../lib/checkout-verify-client';

const TEMP_DB_NAME = `celestials_temp_test_batch3ec_${process.pid}_${Date.now()}`;
const TEMP_MONGO_URI = `mongodb://127.0.0.1:27017/${TEMP_DB_NAME}`;
const TEST_KEY_ID = 'rzp_test_reconcile_key';
const TEST_KEY_SECRET = 'rzp_test_reconcile_secret';
const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID = '507f1f77bcf86cd799439022';

function makeReconcileReq(body?: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/razorpay/reconcile', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
        ? body
        : JSON.stringify(body),
  });
}

describe('Admin payment reconciliation & checkout recovery (isolated MongoDB)', () => {
  let conn: Connection;
  let TempPayment: Model<IPayment>;
  let TempPaymentOrder: Model<IPaymentOrder>;

  before(async () => {
    conn = await mongoose.createConnection(TEMP_MONGO_URI).asPromise();
    TempPayment = conn.model<IPayment>('Payment', PaymentSchema);
    TempPaymentOrder = conn.model<IPaymentOrder>('PaymentOrder', PaymentOrderSchema);
    await Promise.all([TempPayment.syncIndexes(), TempPaymentOrder.syncIndexes()]);
  });

  after(async () => {
    if (conn) {
      await conn.dropDatabase();
      await conn.close();
    }
  });

  function createSettlementDeps(
    overrides: Partial<RazorpayVerifyDependencies> = {}
  ): Partial<RazorpayVerifyDependencies> {
    return {
      connectDb: async () => conn,
      findUserById: async (id) =>
        id === USER_ID
          ? {
              _id: USER_ID,
              email: 'alice@example.com',
              firstName: 'Alice',
              lastName: 'Sharma',
            }
          : null,
      findProductById: async (id) =>
        id === PRODUCT_ID
          ? { _id: PRODUCT_ID, name: 'Amethyst', onSale: 'No', price: 1500, priceDrop: 0 }
          : null,
      findCourseById: async () => null,
      getRazorpayCredentials: () => ({
        keyId: TEST_KEY_ID,
        keySecret: TEST_KEY_SECRET,
      }),
      fetchRazorpayOrder: async (orderId) => ({
        id: orderId,
        amount: 150000,
        currency: 'INR',
        status: 'paid',
        notes: {
          itemType: 'product',
          itemId: PRODUCT_ID,
          userId: USER_ID,
          userEmail: 'alice@example.com',
        },
      }),
      fetchRazorpayPayment: async (paymentId) => ({
        id: paymentId,
        order_id: 'order_unknown',
        amount: 150000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
      findPaymentByPaymentId: (pid) =>
        TempPayment.findOne({ paymentId: pid }).select('-__v').lean<PaymentRecordData | null>(),
      findPaymentByOrderId: (oid) =>
        TempPayment.findOne({ orderId: oid, status: 'SUCCESS' })
          .select('-__v')
          .lean<PaymentRecordData | null>(),
      saveVerifiedPayment: async (input) => {
        const created = await TempPayment.create(input);
        const plain = created.toObject() as PaymentRecordData & { __v?: unknown };
        delete plain.__v;
        return plain;
      },
      findPaymentOrderByOrderId: (oid) =>
        TempPaymentOrder.findOne({ orderId: oid })
          .select('-__v')
          .lean<PaymentOrderRecordData | null>(),
      markPaymentOrderPaid: async ({ orderId: oid, paymentId: pid, reconciledAt }) => {
        const updateFields: Record<string, unknown> = { status: 'PAID', paymentId: pid };
        if (reconciledAt) updateFields.reconciledAt = reconciledAt;
        return TempPaymentOrder.findOneAndUpdate(
          { orderId: oid, $or: [{ status: { $ne: 'PAID' } }, { paymentId: pid }] },
          { $set: updateFields },
          { returnDocument: 'after' }
        )
          .select('-__v')
          .lean<PaymentOrderRecordData | null>();
      },
      ...overrides,
    };
  }

  function createReconcileDeps(
    reconcileOverrides: Partial<ReconcileDependencies> = {},
    settlementOverrides: Partial<RazorpayVerifyDependencies> = {}
  ): Partial<ReconcileDependencies> {
    return {
      requireAdminAuth: async () => ({
        authorized: true,
        user: {
          id: 'admin_id_1',
          email: 'admin@example.com',
          firstName: 'Admin',
          lastName: 'User',
          isVerified: true,
        },
      }),
      enforceReconcileRateLimit: async () => null,
      connectDb: async () => conn,
      findPendingPaymentOrders: (limit) =>
        TempPaymentOrder.find({ status: 'CREATED' })
          .sort({ lastReconciledAt: 1, createdAt: 1 })
          .limit(limit)
          .select('-__v')
          .lean<PaymentOrderRecordData[]>(),
      markPaymentOrderChecked: async (orderId, checkedAt) => {
        await TempPaymentOrder.updateOne(
          { orderId, status: 'CREATED' },
          { $set: { lastReconciledAt: checkedAt } }
        );
      },
      getRazorpayCredentials: () => ({
        keyId: TEST_KEY_ID,
        keySecret: TEST_KEY_SECRET,
      }),
      settlementOverrides: createSettlementDeps(settlementOverrides),
      ...reconcileOverrides,
    };
  }

  it('enforces admin auth (401 anonymous, 403 non-admin, 200 admin) and rejects invalid/forbidden inputs', async () => {
    let dbQueried = false;
    const anonRes = await handleAdminReconcilePayments(
      makeReconcileReq(),
      createReconcileDeps({
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 }),
        }),
        findPendingPaymentOrders: async () => {
          dbQueried = true;
          return [];
        },
      })
    );
    assert.equal(anonRes.status, 401);
    assert.equal(dbQueried, false);

    const nonAdminRes = await handleAdminReconcilePayments(
      makeReconcileReq(),
      createReconcileDeps({
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 }),
        }),
        findPendingPaymentOrders: async () => {
          dbQueried = true;
          return [];
        },
      })
    );
    assert.equal(nonAdminRes.status, 403);
    assert.equal(dbQueried, false);

    const forbiddenBodyRes = await handleAdminReconcilePayments(
      makeReconcileReq({ amount: 1, userId: USER_ID }),
      createReconcileDeps()
    );
    assert.equal(forbiddenBodyRes.status, 400);

    const badLimitRes = await handleAdminReconcilePayments(
      makeReconcileReq({ limit: MAX_RECONCILE_BATCH_SIZE + 1 }),
      createReconcileDeps()
    );
    assert.equal(badLimitRes.status, 400);

    const okEmptyRes = await handleAdminReconcilePayments(
      makeReconcileReq(),
      createReconcileDeps()
    );
    const okData = await okEmptyRes.json();
    assert.equal(okEmptyRes.status, 200);
    assert.equal(okData.success, true);
    assert.equal(okData.summary.ordersInspected, 0);
  });

  it('recovers captured payments, leaves pending/failed/refunded unpaid, rejects mismatches, and avoids duplicates', async () => {
    const ordersToSeed = [
      { orderId: 'order_rec_captured_1', amountPaise: 150000, amountRupees: 1500 },
      { orderId: 'order_rec_pending_2', amountPaise: 150000, amountRupees: 1500 },
      { orderId: 'order_rec_failed_3', amountPaise: 150000, amountRupees: 1500 },
      { orderId: 'order_rec_refunded_4', amountPaise: 150000, amountRupees: 1500 },
      { orderId: 'order_rec_mismatch_5', amountPaise: 150000, amountRupees: 1500 },
      { orderId: 'order_rec_partial_6', amountPaise: 150000, amountRupees: 1500 },
    ];

    for (const o of ordersToSeed) {
      await TempPaymentOrder.create({
        orderId: o.orderId,
        userId: new mongoose.Types.ObjectId(USER_ID),
        userEmail: 'alice@example.com',
        itemType: 'product',
        itemId: PRODUCT_ID,
        amountPaise: o.amountPaise,
        amountRupees: o.amountRupees,
        currency: 'INR',
        status: 'CREATED',
      });
    }

    // Seed partial-failure Payment already existing for order_rec_partial_6 while PaymentOrder remained CREATED
    await TempPayment.create({
      orderId: 'order_rec_partial_6',
      paymentId: 'pay_rec_partial_6',
      amount: 1500,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      userName: 'Alice Sharma',
      itemType: 'product',
      itemId: PRODUCT_ID,
      status: 'SUCCESS',
    });

    const paymentsMap: Record<string, Array<{ id: string; status: string; amount: number; amount_refunded?: number }>> = {
      order_rec_captured_1: [
        { id: 'pay_failed_first', status: 'failed', amount: 150000 },
        { id: 'pay_rec_captured_1', status: 'captured', amount: 150000, amount_refunded: 0 },
      ],
      order_rec_pending_2: [
        { id: 'pay_rec_pending_2', status: 'authorized', amount: 150000, amount_refunded: 0 },
      ],
      order_rec_failed_3: [
        { id: 'pay_rec_failed_3', status: 'failed', amount: 150000 },
      ],
      order_rec_refunded_4: [
        { id: 'pay_rec_refunded_4', status: 'captured', amount: 150000, amount_refunded: 150000 },
      ],
      order_rec_mismatch_5: [
        { id: 'pay_rec_mismatch_5', status: 'captured', amount: 100, amount_refunded: 0 },
      ],
      order_rec_partial_6: [
        { id: 'pay_rec_partial_6', status: 'captured', amount: 150000, amount_refunded: 0 },
      ],
    };

    const deps = createReconcileDeps(
      {
        fetchOrderPayments: async (orderId) => ({
          items: (paymentsMap[orderId] || []).map((p) => ({
            id: p.id,
            order_id: orderId,
            amount: p.amount,
            currency: 'INR',
            status: p.status,
            amount_refunded: p.amount_refunded ?? 0,
          })),
        }),
      },
      {
        fetchRazorpayPayment: async (paymentId) => {
          for (const [oid, list] of Object.entries(paymentsMap)) {
            const found = list.find((p) => p.id === paymentId);
            if (found) {
              return {
                id: found.id,
                order_id: oid,
                amount: found.amount,
                currency: 'INR',
                status: found.status,
                amount_refunded: found.amount_refunded ?? 0,
              };
            }
          }
          throw new Error('Payment not found');
        },
      }
    );

    const res = await handleAdminReconcilePayments(makeReconcileReq({ limit: 20 }), deps);
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.deepEqual(data.summary, {
      ordersInspected: 6,
      recovered: 1,
      alreadyPaid: 1,
      pendingOrFailed: 3,
      errors: 1,
      batchLimit: 20,
    });

    // Ensure no customer emails or secrets appear in response summary
    const rawResponseText = JSON.stringify(data);
    assert.equal(rawResponseText.includes('alice@example.com'), false);
    assert.equal(rawResponseText.includes(TEST_KEY_SECRET), false);

    // Check DB state
    const capOrder = await TempPaymentOrder.findOne({ orderId: 'order_rec_captured_1' }).lean();
    assert.equal(capOrder?.status, 'PAID');
    assert.equal(capOrder?.paymentId, 'pay_rec_captured_1');
    assert.ok(capOrder?.reconciledAt);
    assert.equal(await TempPayment.countDocuments({ paymentId: 'pay_rec_captured_1', status: 'SUCCESS' }), 1);

    const partialOrder = await TempPaymentOrder.findOne({ orderId: 'order_rec_partial_6' }).lean();
    assert.equal(partialOrder?.status, 'PAID');
    assert.equal(await TempPayment.countDocuments({ paymentId: 'pay_rec_partial_6' }), 1);

    for (const stillCreated of [
      'order_rec_pending_2',
      'order_rec_failed_3',
      'order_rec_refunded_4',
      'order_rec_mismatch_5',
    ]) {
      assert.equal(
        (await TempPaymentOrder.findOne({ orderId: stillCreated }).lean())?.status,
        'CREATED'
      );
      assert.equal(await TempPayment.countDocuments({ orderId: stillCreated }), 0);
    }

    // Repeated reconciliation must create zero duplicates
    const secondRun = await handleAdminReconcilePayments(makeReconcileReq({ limit: 20 }), deps);
    const secondData = await secondRun.json();
    assert.equal(secondRun.status, 200);
    assert.equal(secondData.summary.recovered, 0);
    assert.equal(await TempPayment.countDocuments({ paymentId: 'pay_rec_captured_1' }), 1);
    assert.equal(await TempPayment.countDocuments({ paymentId: 'pay_rec_partial_6' }), 1);
  });

  it('handles gateway failures safely and processes pending orders in bounded batches', async () => {
    await TempPaymentOrder.deleteMany({});

    const boundedOrders = [
      'order_batch_1',
      'order_batch_2',
      'order_batch_3',
      'order_batch_4',
    ];
    for (const oid of boundedOrders) {
      await TempPaymentOrder.create({
        orderId: oid,
        userId: new mongoose.Types.ObjectId(USER_ID),
        userEmail: 'alice@example.com',
        itemType: 'product',
        itemId: PRODUCT_ID,
        amountPaise: 150000,
        amountRupees: 1500,
        currency: 'INR',
        status: 'CREATED',
      });
    }

    let failFirstOrder = true;
    const batchDeps = createReconcileDeps(
      {
        fetchOrderPayments: async (orderId) => {
          if (orderId === 'order_batch_1' && failFirstOrder) {
            throw new Error(`Gateway 503 with secret=${TEST_KEY_SECRET}`);
          }
          return {
            items: [
              {
                id: `pay_${orderId}`,
                order_id: orderId,
                amount: 150000,
                currency: 'INR',
                status: 'captured',
                amount_refunded: 0,
              },
            ],
          };
        },
      },
      {
        fetchRazorpayPayment: async (paymentId) => ({
          id: paymentId,
          order_id: paymentId.replace('pay_', ''),
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      }
    );

    // Bounded batch of 2: order_batch_1 errors (gateway), order_batch_2 recovers; 3 & 4 untouched
    const batch1Res = await handleAdminReconcilePayments(
      makeReconcileReq({ limit: 2 }),
      batchDeps
    );
    const batch1Data = await batch1Res.json();
    assert.equal(batch1Res.status, 200);
    assert.equal(batch1Data.summary.ordersInspected, 2);
    assert.equal(batch1Data.summary.errors, 1);
    assert.equal(batch1Data.summary.recovered, 1);
    assert.equal(JSON.stringify(batch1Data).includes(TEST_KEY_SECRET), false);
    assert.equal((await TempPaymentOrder.findOne({ orderId: 'order_batch_1' }).lean())?.status, 'CREATED');
    assert.equal((await TempPaymentOrder.findOne({ orderId: 'order_batch_2' }).lean())?.status, 'PAID');
    assert.equal((await TempPaymentOrder.findOne({ orderId: 'order_batch_3' }).lean())?.status, 'CREATED');

    // Retry with gateway healthy recovers remaining 3 CREATED orders cleanly across bounded limit 3
    failFirstOrder = false;
    const batch2Res = await handleAdminReconcilePayments(
      makeReconcileReq({ limit: 3 }),
      batchDeps
    );
    const batch2Data = await batch2Res.json();
    assert.equal(batch2Res.status, 200);
    assert.equal(batch2Data.summary.ordersInspected, 3);
    assert.equal(batch2Data.summary.recovered, 3);
    assert.equal(await TempPaymentOrder.countDocuments({ status: 'CREATED' }), 0);
    assert.equal(await TempPaymentOrder.countDocuments({ status: 'PAID' }), 4);
  });

  it('checkout recovery retries the same order/payment cleanly, refreshes once on 401, and never creates a new order', async () => {
    const basePayload: CheckoutVerifyPayload = {
      razorpay_order_id: 'order_client_1',
      razorpay_payment_id: 'pay_client_1',
      razorpay_signature: 'a'.repeat(64),
      amount: 150000,
      user: { name: 'Alice Sharma', email: 'alice@example.com' },
    };

    // 1. Network drop -> transient 502 -> success on 3rd attempt with identical order/payment IDs
    const calls1: Array<{ url: string; body: string | null }> = [];
    let attempt1 = 0;
    const recoveredResult = await verifyPaymentWithRecovery(basePayload, {
      retryDelaysMs: [0, 0],
      fetchFn: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls1.push({ url, body: typeof init?.body === 'string' ? init.body : null });
        attempt1 += 1;
        if (attempt1 === 1) {
          throw new Error('Network disconnected');
        }
        if (attempt1 === 2) {
          return new Response(JSON.stringify({ success: false, message: 'Gateway 502' }), {
            status: 502,
          });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }) as typeof fetch,
    });

    assert.equal(recoveredResult.status, 'verified');
    assert.equal(calls1.length, 3);
    assert.equal(calls1.every((c) => c.url === '/api/razorpay/verify'), true);
    assert.equal(
      calls1.every((c) => {
        const parsed = JSON.parse(c.body || '{}');
        return (
          parsed.razorpay_order_id === 'order_client_1' &&
          parsed.razorpay_payment_id === 'pay_client_1'
        );
      }),
      true
    );

    // 2. 401 triggers single /api/auth/refresh, then retries exact same verify payload and succeeds
    const calls2: string[] = [];
    let verifyCount2 = 0;
    const refreshedResult = await verifyPaymentWithRecovery(basePayload, {
      retryDelaysMs: [0, 0],
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls2.push(url);
        if (url === '/api/razorpay/verify') {
          verifyCount2 += 1;
          if (verifyCount2 === 1) {
            return new Response(JSON.stringify({ success: false, message: 'Unauthorized' }), {
              status: 401,
            });
          }
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        if (url === '/api/auth/refresh') {
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        throw new Error(`Unexpected URL ${url}`);
      }) as typeof fetch,
    });

    assert.equal(refreshedResult.status, 'verified');
    assert.deepEqual(calls2, [
      '/api/razorpay/verify',
      '/api/auth/refresh',
      '/api/razorpay/verify',
    ]);

    // 3. Failed refresh returns auth_failed immediately without looping or calling /api/razorpay/order
    const calls3: string[] = [];
    const authFailResult = await verifyPaymentWithRecovery(basePayload, {
      retryDelaysMs: [0, 0],
      fetchFn: (async (input: RequestInfo | URL) => {
        const url = String(input);
        calls3.push(url);
        return new Response(JSON.stringify({ success: false }), { status: 401 });
      }) as typeof fetch,
    });
    assert.equal(authFailResult.status, 'auth_failed');
    assert.deepEqual(calls3, ['/api/razorpay/verify', '/api/auth/refresh']);

    // 4. Exhausted transient errors return pending_verification and never falsely report verified
    let calls4 = 0;
    const pendingResult = await verifyPaymentWithRecovery(basePayload, {
      maxAttempts: 3,
      retryDelaysMs: [0, 0],
      fetchFn: (async (input: RequestInfo | URL) => {
        assert.equal(String(input), '/api/razorpay/verify');
        calls4 += 1;
        return new Response(JSON.stringify({ success: false }), { status: 503 });
      }) as typeof fetch,
    });
    assert.equal(pendingResult.status, 'pending_verification');
    assert.equal(calls4, 3);
  });

  it('prevents abandoned CREATED orders from starving newer pending orders and reconsiders checked orders later', async () => {
    await TempPaymentOrder.deleteMany({});
    await TempPayment.deleteMany({});

    const t0 = new Date('2026-12-22T01:00:00.000Z');
    const orders = [
      { orderId: 'order_abandoned_1', createdAt: new Date(t0.getTime() + 1000) },
      { orderId: 'order_abandoned_2', createdAt: new Date(t0.getTime() + 2000) },
      { orderId: 'order_abandoned_3', createdAt: new Date(t0.getTime() + 3000) },
      { orderId: 'order_newer_captured_4', createdAt: new Date(t0.getTime() + 4000) },
    ];

    for (const o of orders) {
      await TempPaymentOrder.create({
        orderId: o.orderId,
        userId: new mongoose.Types.ObjectId(USER_ID),
        userEmail: 'alice@example.com',
        itemType: 'product',
        itemId: PRODUCT_ID,
        amountPaise: 150000,
        amountRupees: 1500,
        currency: 'INR',
        status: 'CREATED',
        createdAt: o.createdAt,
      });
    }

    let abandoned1CapturedLater = false;
    const inspectedHistory: string[][] = [];

    const starvationDeps = createReconcileDeps(
      {
        fetchOrderPayments: async (orderId) => {
          if (
            orderId === 'order_newer_captured_4' ||
            (orderId === 'order_abandoned_1' && abandoned1CapturedLater)
          ) {
            return {
              items: [
                {
                  id: `pay_${orderId}`,
                  order_id: orderId,
                  amount: 150000,
                  currency: 'INR',
                  status: 'captured',
                  amount_refunded: 0,
                },
              ],
            };
          }
          return { items: [] };
        },
      },
      {
        fetchRazorpayPayment: async (paymentId) => ({
          id: paymentId,
          order_id: paymentId.replace('pay_', ''),
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      }
    );

    // Run 1 (limit: 2): inspects abandoned_1 and abandoned_2, sets lastReconciledAt
    const run1Res = await handleAdminReconcilePayments(
      makeReconcileReq({ limit: 2 }),
      starvationDeps
    );
    const run1Data = await run1Res.json();
    inspectedHistory.push(run1Data.results.map((r: { orderId: string }) => r.orderId));
    assert.deepEqual(inspectedHistory[0], ['order_abandoned_1', 'order_abandoned_2']);
    assert.equal(run1Data.summary.recovered, 0);
    assert.ok((await TempPaymentOrder.findOne({ orderId: 'order_abandoned_1' }).lean())?.lastReconciledAt);
    assert.ok((await TempPaymentOrder.findOne({ orderId: 'order_abandoned_2' }).lean())?.lastReconciledAt);

    // Run 2 (limit: 2): unchecked abandoned_3 and newer_captured_4 come BEFORE already-checked 1 & 2!
    const run2Res = await handleAdminReconcilePayments(
      makeReconcileReq({ limit: 2 }),
      starvationDeps
    );
    const run2Data = await run2Res.json();
    inspectedHistory.push(run2Data.results.map((r: { orderId: string }) => r.orderId));
    assert.deepEqual(inspectedHistory[1], ['order_abandoned_3', 'order_newer_captured_4']);
    assert.equal(run2Data.summary.recovered, 1);
    assert.equal(
      (await TempPaymentOrder.findOne({ orderId: 'order_newer_captured_4' }).lean())?.status,
      'PAID'
    );

    // Run 3 (limit: 3): previously checked abandoned_1..3 are reconsidered cleanly in least-recently-checked order
    abandoned1CapturedLater = true;
    const run3Res = await handleAdminReconcilePayments(
      makeReconcileReq({ limit: 3 }),
      starvationDeps
    );
    const run3Data = await run3Res.json();
    assert.equal(run3Data.summary.ordersInspected, 3);
    assert.equal(run3Data.summary.recovered, 1);
    assert.equal(
      (await TempPaymentOrder.findOne({ orderId: 'order_abandoned_1' }).lean())?.status,
      'PAID'
    );
    assert.equal(await TempPayment.countDocuments({ orderId: 'order_abandoned_1', status: 'SUCCESS' }), 1);
  });

  it('handleCronReconcilePayments enforces CRON_SECRET config/auth and reconciles via Bearer token', async () => {
    const cronReq = (authHeader?: string) =>
      new NextRequest('http://localhost:3000/api/cron/reconcile-payments', {
        method: 'GET',
        headers: authHeader ? { authorization: authHeader } : {},
      });

    const missingSecretRes = await handleCronReconcilePayments(cronReq('Bearer any'), {
      getCronSecret: () => null,
    });
    assert.equal(missingSecretRes.status, 503);

    const shortSecretRes = await handleCronReconcilePayments(cronReq('Bearer short-secret'), {
      getCronSecret: () => 'short-secret',
    });
    assert.equal(shortSecretRes.status, 503);

    const validSecret = 'a'.repeat(32);
    const badBearerRes = await handleCronReconcilePayments(cronReq(`Bearer ${'b'.repeat(32)}`), {
      getCronSecret: () => validSecret,
    });
    assert.equal(badBearerRes.status, 401);

    let receivedLimit = 0;
    const okCronRes = await handleCronReconcilePayments(cronReq(`Bearer ${validSecret}`), {
      getCronSecret: () => validSecret,
      reconcileOrders: async (limit = 25) => {
        receivedLimit = limit;
        return {
          ok: true,
          summary: {
            ordersInspected: 2,
            recovered: 1,
            alreadyPaid: 1,
            pendingOrFailed: 0,
            errors: 0,
            batchLimit: limit,
          },
          results: [],
        };
      },
    });
    assert.equal(okCronRes.status, 200);
    assert.equal(receivedLimit, 25);
    assert.match(okCronRes.headers.get('cache-control') ?? '', /no-store/);
    const cronJson = await okCronRes.json();
    assert.equal(cronJson.success, true);
    assert.equal(cronJson.summary.recovered, 1);
  });
});
