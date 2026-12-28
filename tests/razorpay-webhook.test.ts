import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import mongoose, { type Connection, type Model } from 'mongoose';
import { NextRequest } from 'next/server';
import { PaymentSchema, type IPayment } from '../models/Payment';
import { PaymentOrderSchema, type IPaymentOrder } from '../models/PaymentOrder';
import { WebhookEventSchema, type IWebhookEvent } from '../models/WebhookEvent';
import {
  handleVerifyRazorpayPayment,
  type PaymentOrderRecordData,
  type PaymentRecordData,
  type RazorpayVerifyDependencies,
} from '../lib/razorpay-verify';
import {
  handleRazorpayWebhook,
  type RazorpayWebhookDependencies,
  type WebhookEventRecordData,
} from '../lib/razorpay-webhook';

const TEMP_DB_NAME = `celestials_temp_test_batch3eb_${process.pid}_${Date.now()}`;
const TEMP_MONGO_URI = `mongodb://127.0.0.1:27017/${TEMP_DB_NAME}`;
const TEST_WEBHOOK_SECRET = 'whsec_test_secret_3eb_12345';
const TEST_RAZORPAY_KEY_ID = 'rzp_test_key_3eb';
const TEST_RAZORPAY_KEY_SECRET = 'rzp_test_secret_3eb';
const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID = '507f1f77bcf86cd799439022';

function signRawWebhook(rawBody: string, secret = TEST_WEBHOOK_SECRET): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

function signClientPayment(orderId: string, paymentId: string): string {
  return crypto
    .createHmac('sha256', TEST_RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function makeWebhookRequest(
  rawBody: string,
  headers: { signature?: string | null; eventId?: string | null } = {}
): NextRequest {
  const headerInit: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (headers.signature !== null) {
    headerInit['x-razorpay-signature'] =
      headers.signature ?? signRawWebhook(rawBody);
  }
  if (headers.eventId !== null) {
    headerInit['x-razorpay-event-id'] = headers.eventId ?? 'evt_default_001';
  }
  return new NextRequest('http://localhost:3000/api/razorpay/webhook', {
    method: 'POST',
    headers: headerInit,
    body: rawBody,
  });
}

function makeCapturedPayload(orderId: string, paymentId: string) {
  return JSON.stringify({
    entity: 'event',
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount: 150000,
          currency: 'INR',
          status: 'captured',
        },
      },
    },
  });
}

function makeOrderPaidPayload(orderId: string, paymentId: string) {
  return JSON.stringify({
    entity: 'event',
    event: 'order.paid',
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount: 150000,
          currency: 'INR',
          status: 'captured',
        },
      },
      order: {
        entity: {
          id: orderId,
          amount: 150000,
          currency: 'INR',
          status: 'paid',
        },
      },
    },
  });
}

function makeFailedPayload(orderId: string, paymentId: string) {
  return JSON.stringify({
    entity: 'event',
    event: 'payment.failed',
    payload: {
      payment: {
        entity: {
          id: paymentId,
          order_id: orderId,
          amount: 150000,
          currency: 'INR',
          status: 'failed',
        },
      },
    },
  });
}

describe('Razorpay webhook & event idempotency (isolated MongoDB)', () => {
  let conn: Connection;
  let TempPayment: Model<IPayment>;
  let TempPaymentOrder: Model<IPaymentOrder>;
  let TempWebhookEvent: Model<IWebhookEvent>;

  before(async () => {
    conn = await mongoose.createConnection(TEMP_MONGO_URI).asPromise();
    TempPayment = conn.model<IPayment>('Payment', PaymentSchema);
    TempPaymentOrder = conn.model<IPaymentOrder>('PaymentOrder', PaymentOrderSchema);
    TempWebhookEvent = conn.model<IWebhookEvent>('WebhookEvent', WebhookEventSchema);
    await Promise.all([
      TempPayment.syncIndexes(),
      TempPaymentOrder.syncIndexes(),
      TempWebhookEvent.syncIndexes(),
    ]);
  });

  after(async () => {
    if (conn) {
      await conn.dropDatabase();
      await conn.close();
    }
  });

  function createIsolatedSettlementDeps(
    overrides: Partial<RazorpayVerifyDependencies> = {}
  ): Partial<RazorpayVerifyDependencies> {
    return {
      enforceVerifyRateLimit: async () => null,
      getUserFromRequest: async () => ({
        userId: USER_ID,
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Sharma',
        isVerified: true,
        sessionId: 'e'.repeat(64),
        tokenType: 'access',
      }),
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
          ? { _id: PRODUCT_ID, name: 'Quartz Crystal', onSale: 'No', price: 1500, priceDrop: 0 }
          : null,
      findCourseById: async () => null,
      getRazorpayCredentials: () => ({
        keyId: TEST_RAZORPAY_KEY_ID,
        keySecret: TEST_RAZORPAY_KEY_SECRET,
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

  function createIsolatedWebhookDeps(
    webhookOverrides: Partial<RazorpayWebhookDependencies> = {},
    settlementOverrides: Partial<RazorpayVerifyDependencies> = {}
  ): Partial<RazorpayWebhookDependencies> {
    return {
      getWebhookSecret: () => TEST_WEBHOOK_SECRET,
      connectDb: async () => conn,
      findWebhookEventByEventId: (eventId) =>
        TempWebhookEvent.findOne({ eventId })
          .select('-__v')
          .lean<WebhookEventRecordData | null>(),
      saveWebhookEvent: async (input) => {
        const created = await TempWebhookEvent.create(input);
        const plain = created.toObject() as WebhookEventRecordData & { __v?: unknown };
        delete plain.__v;
        return plain;
      },
      settlementOverrides: createIsolatedSettlementDeps(settlementOverrides),
      ...webhookOverrides,
    };
  }

  it('enforces unique eventId index on WebhookEvent', async () => {
    const indexes = await TempWebhookEvent.collection.indexes();
    assert.deepEqual(
      indexes.map((idx) => idx.name).sort(),
      ['_id_', 'eventId_1']
    );
    const eventIdIdx = indexes.find((idx) => idx.name === 'eventId_1');
    assert.equal(eventIdIdx?.unique, true);
  });

  it('rejects missing signature, invalid signature, modified raw body, and missing webhook secret', async () => {
    const rawBody = makeCapturedPayload('order_sig_1', 'pay_sig_1');
    let settlementCalled = false;
    const deps = createIsolatedWebhookDeps({
      settlePayment: async () => {
        settlementCalled = true;
        throw new Error('Should not be called');
      },
    });

    // 1. Missing webhook signature
    const missingSigRes = await handleRazorpayWebhook(
      makeWebhookRequest(rawBody, { signature: null, eventId: 'evt_missing_sig' }),
      deps
    );
    assert.equal(missingSigRes.status, 401);

    // 2. Invalid signature (wrong secret / non-hex)
    const wrongSigRes = await handleRazorpayWebhook(
      makeWebhookRequest(rawBody, {
        signature: signRawWebhook(rawBody, 'wrong_webhook_secret'),
        eventId: 'evt_wrong_sig',
      }),
      deps
    );
    assert.equal(wrongSigRes.status, 401);

    const nonHexRes = await handleRazorpayWebhook(
      makeWebhookRequest(rawBody, { signature: 'bad-sig', eventId: 'evt_bad_hex' }),
      deps
    );
    assert.equal(nonHexRes.status, 401);

    // 3. Modified raw request body (signature computed for original body, tampered body sent)
    const validSigForOriginal = signRawWebhook(rawBody);
    const modifiedBody = rawBody.replace('150000', '100');
    const modifiedRes = await handleRazorpayWebhook(
      makeWebhookRequest(modifiedBody, {
        signature: validSigForOriginal,
        eventId: 'evt_modified_body',
      }),
      deps
    );
    assert.equal(modifiedRes.status, 401);

    // 4. Missing webhook secret
    const missingSecretRes = await handleRazorpayWebhook(
      makeWebhookRequest(rawBody, { eventId: 'evt_no_secret' }),
      createIsolatedWebhookDeps({ getWebhookSecret: () => null })
    );
    assert.equal(missingSecretRes.status, 500);

    assert.equal(settlementCalled, false);
    assert.equal(await TempWebhookEvent.countDocuments(), 0);
  });

  it('settles valid payment.captured and order.paid events without browser cookies', async () => {
    const orderId1 = 'order_wh_cap_1';
    const paymentId1 = 'pay_wh_cap_1';
    await TempPaymentOrder.create({
      orderId: orderId1,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    const capRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(orderId1, paymentId1), {
        eventId: 'evt_cap_1',
      }),
      createIsolatedWebhookDeps(
        {},
        {
          fetchRazorpayPayment: async (pid) => ({
            id: pid,
            order_id: orderId1,
            amount: 150000,
            currency: 'INR',
            status: 'captured',
            amount_refunded: 0,
          }),
        }
      )
    );
    assert.equal(capRes.status, 200);
    const payment1 = await TempPayment.findOne({ paymentId: paymentId1 }).lean();
    assert.ok(payment1);
    assert.equal(payment1.status, 'SUCCESS');
    assert.equal(payment1.amount, 1500);
    assert.equal(String(payment1.userId), USER_ID);
    assert.equal(payment1.userEmail, 'alice@example.com');
    const order1 = await TempPaymentOrder.findOne({ orderId: orderId1 }).lean();
    assert.equal(order1?.status, 'PAID');
    assert.equal(order1?.paymentId, paymentId1);
    assert.ok(order1?.reconciledAt);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId: 'evt_cap_1', status: 'PROCESSED' }), 1);

    // 6. Valid order.paid event
    const orderId2 = 'order_wh_paid_2';
    const paymentId2 = 'pay_wh_paid_2';
    await TempPaymentOrder.create({
      orderId: orderId2,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    const paidRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeOrderPaidPayload(orderId2, paymentId2), {
        eventId: 'evt_order_paid_2',
      }),
      createIsolatedWebhookDeps(
        {},
        {
          fetchRazorpayPayment: async (pid) => ({
            id: pid,
            order_id: orderId2,
            amount: 150000,
            currency: 'INR',
            status: 'captured',
            amount_refunded: 0,
          }),
        }
      )
    );
    assert.equal(paidRes.status, 200);
    assert.equal(await TempPayment.countDocuments({ paymentId: paymentId2, status: 'SUCCESS' }), 1);
    assert.equal((await TempPaymentOrder.findOne({ orderId: orderId2 }).lean())?.status, 'PAID');
  });

  it('handles webhook arriving before or after browser verification without duplicates', async () => {
    // 7. Webhook arrives BEFORE browser verification
    const orderBefore = 'order_race_before_1';
    const payBefore = 'pay_race_before_1';
    await TempPaymentOrder.create({
      orderId: orderBefore,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    const settlementDepsBefore = createIsolatedSettlementDeps({
      fetchRazorpayPayment: async (pid) => ({
        id: pid,
        order_id: orderBefore,
        amount: 150000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });

    const whFirst = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(orderBefore, payBefore), {
        eventId: 'evt_before_1',
      }),
      createIsolatedWebhookDeps({}, { ...settlementDepsBefore })
    );
    assert.equal(whFirst.status, 200);

    const browserSecond = await handleVerifyRazorpayPayment(
      new NextRequest('http://localhost:3000/api/razorpay/verify', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          razorpay_order_id: orderBefore,
          razorpay_payment_id: payBefore,
          razorpay_signature: signClientPayment(orderBefore, payBefore),
        }),
      }),
      settlementDepsBefore
    );
    assert.equal(browserSecond.status, 200);
    assert.equal(await TempPayment.countDocuments({ paymentId: payBefore }), 1);

    // 8. Webhook arrives AFTER browser verification
    const orderAfter = 'order_race_after_2';
    const payAfter = 'pay_race_after_2';
    await TempPaymentOrder.create({
      orderId: orderAfter,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    const settlementDepsAfter = createIsolatedSettlementDeps({
      fetchRazorpayPayment: async (pid) => ({
        id: pid,
        order_id: orderAfter,
        amount: 150000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });

    const browserFirst = await handleVerifyRazorpayPayment(
      new NextRequest('http://localhost:3000/api/razorpay/verify', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          razorpay_order_id: orderAfter,
          razorpay_payment_id: payAfter,
          razorpay_signature: signClientPayment(orderAfter, payAfter),
        }),
      }),
      settlementDepsAfter
    );
    assert.equal(browserFirst.status, 200);

    const whSecond = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(orderAfter, payAfter), {
        eventId: 'evt_after_2',
      }),
      createIsolatedWebhookDeps({}, { ...settlementDepsAfter })
    );
    assert.equal(whSecond.status, 200);
    assert.equal(await TempPayment.countDocuments({ paymentId: payAfter }), 1);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId: 'evt_after_2' }), 1);
  });

  it('deduplicates repeated and concurrent duplicate webhook deliveries cleanly', async () => {
    const orderId = 'order_dup_wh_1';
    const paymentId = 'pay_dup_wh_1';
    const eventId = 'evt_concurrent_dup_1';
    const rawBody = makeCapturedPayload(orderId, paymentId);

    await TempPaymentOrder.create({
      orderId,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    let fetchCount = 0;
    const deps = createIsolatedWebhookDeps(
      {},
      {
        fetchRazorpayOrder: async (oid) => {
          fetchCount += 1;
          return {
            id: oid,
            amount: 150000,
            currency: 'INR',
            status: 'paid',
            notes: {
              itemType: 'product',
              itemId: PRODUCT_ID,
              userId: USER_ID,
              userEmail: 'alice@example.com',
            },
          };
        },
        fetchRazorpayPayment: async (pid) => ({
          id: pid,
          order_id: orderId,
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      }
    );

    // 10. Concurrent duplicate webhook requests
    const [c1, c2] = await Promise.all([
      handleRazorpayWebhook(makeWebhookRequest(rawBody, { eventId }), deps),
      handleRazorpayWebhook(makeWebhookRequest(rawBody, { eventId }), deps),
    ]);
    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);
    assert.equal(fetchCount, 1);
    assert.equal(await TempPayment.countDocuments({ paymentId }), 1);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId }), 1);

    // 9. Repeated delivery of same event
    const r3 = await handleRazorpayWebhook(makeWebhookRequest(rawBody, { eventId }), deps);
    const d3 = await r3.json();
    assert.equal(r3.status, 200);
    assert.equal(d3.duplicate, true);
    assert.equal(fetchCount, 1);

    // DB-level unique eventId protection against concurrent direct inserts (simulating separate processes)
    await assert.rejects(
      () =>
        TempWebhookEvent.create({
          eventId,
          eventType: 'payment.captured',
          orderId,
          paymentId,
          status: 'PROCESSED',
          processedAt: new Date(),
        }),
      (err: unknown) => (err as { code?: number }).code === 11000
    );
  });

  it('handles payment.failed safely without creating SUCCESS Payment or downgrading PAID orders', async () => {
    // 11. payment.failed on CREATED order keeps order eligible for later successful payment
    const retryableOrderId = 'order_retryable_fail_1';
    await TempPaymentOrder.create({
      orderId: retryableOrderId,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    const failRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeFailedPayload(retryableOrderId, 'pay_failed_attempt_1'), {
        eventId: 'evt_fail_1',
      }),
      createIsolatedWebhookDeps()
    );
    assert.equal(failRes.status, 200);
    assert.equal(await TempPayment.countDocuments({ orderId: retryableOrderId }), 0);
    assert.equal(
      (await TempPaymentOrder.findOne({ orderId: retryableOrderId }).lean())?.status,
      'CREATED'
    );

    // Subsequent successful attempt on the same order still settles to PAID
    const laterCaptureRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(retryableOrderId, 'pay_success_attempt_2'), {
        eventId: 'evt_success_after_fail_2',
      }),
      createIsolatedWebhookDeps(
        {},
        {
          fetchRazorpayPayment: async (pid) => ({
            id: pid,
            order_id: retryableOrderId,
            amount: 150000,
            currency: 'INR',
            status: 'captured',
            amount_refunded: 0,
          }),
        }
      )
    );
    assert.equal(laterCaptureRes.status, 200);
    assert.equal(
      (await TempPaymentOrder.findOne({ orderId: retryableOrderId }).lean())?.status,
      'PAID'
    );

    // 12. payment.failed arriving after order is already PAID must not downgrade PAID
    const postPaidFailRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeFailedPayload(retryableOrderId, 'pay_failed_late_3'), {
        eventId: 'evt_late_fail_3',
      }),
      createIsolatedWebhookDeps()
    );
    assert.equal(postPaidFailRes.status, 200);
    assert.equal(
      (await TempPaymentOrder.findOne({ orderId: retryableOrderId }).lean())?.status,
      'PAID'
    );
    assert.equal(
      await TempPayment.countDocuments({ orderId: retryableOrderId, status: 'SUCCESS' }),
      1
    );
  });

  it('acknowledges unknown events safely without modifying payments', async () => {
    const rawBody = JSON.stringify({
      entity: 'event',
      event: 'virtual_account.credited',
      payload: {},
    });
    const paymentsBefore = await TempPayment.countDocuments();
    const res = await handleRazorpayWebhook(
      makeWebhookRequest(rawBody, { eventId: 'evt_unknown_1' }),
      createIsolatedWebhookDeps()
    );
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.received, true);
    assert.equal(data.status, 'IGNORED');
    assert.equal(await TempPayment.countDocuments(), paymentsBefore);
    assert.equal(
      await TempWebhookEvent.countDocuments({ eventId: 'evt_unknown_1', status: 'IGNORED' }),
      1
    );
  });

  it('allows safe retry after settlement failure or WebhookEvent persistence failure and rejects mismatched details', async () => {
    // 14a. Gateway failure during settlement does not mark event processed -> retry succeeds
    const orderRetryId = 'order_retry_gateway_1';
    const payRetryId = 'pay_retry_gateway_1';
    const evtRetryId = 'evt_retry_gateway_1';
    await TempPaymentOrder.create({
      orderId: orderRetryId,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    const failGatewayRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(orderRetryId, payRetryId), {
        eventId: evtRetryId,
      }),
      createIsolatedWebhookDeps(
        {},
        {
          fetchRazorpayOrder: async () => {
            throw new Error('Temporary gateway 502');
          },
        }
      )
    );
    assert.equal(failGatewayRes.status, 502);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId: evtRetryId }), 0);
    assert.equal(await TempPayment.countDocuments({ paymentId: payRetryId }), 0);

    // Retry succeeds cleanly
    const goodSettlementDeps = createIsolatedSettlementDeps({
      fetchRazorpayPayment: async (pid) => ({
        id: pid,
        order_id: orderRetryId,
        amount: 150000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });
    const retryOkRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(orderRetryId, payRetryId), {
        eventId: evtRetryId,
      }),
      createIsolatedWebhookDeps({}, goodSettlementDeps)
    );
    assert.equal(retryOkRes.status, 200);
    assert.equal(await TempPayment.countDocuments({ paymentId: payRetryId }), 1);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId: evtRetryId }), 1);

    // 14b. Failure between settlement and WebhookEvent persistence -> retry is idempotent without duplicate Payment
    const orderEvtFailId = 'order_evt_persist_fail_1';
    const payEvtFailId = 'pay_evt_persist_fail_1';
    const evtPersistFailId = 'evt_persist_fail_1';
    await TempPaymentOrder.create({
      orderId: orderEvtFailId,
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    const failSaveEventRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(orderEvtFailId, payEvtFailId), {
        eventId: evtPersistFailId,
      }),
      createIsolatedWebhookDeps(
        {
          saveWebhookEvent: async () => {
            throw new Error('Transient DB error saving WebhookEvent');
          },
        },
        {
          fetchRazorpayPayment: async (pid) => ({
            id: pid,
            order_id: orderEvtFailId,
            amount: 150000,
            currency: 'INR',
            status: 'captured',
            amount_refunded: 0,
          }),
        }
      )
    );
    assert.equal(failSaveEventRes.status, 500);
    assert.equal(await TempPayment.countDocuments({ paymentId: payEvtFailId }), 1);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId: evtPersistFailId }), 0);

    const retryAfterEvtFailRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(orderEvtFailId, payEvtFailId), {
        eventId: evtPersistFailId,
      }),
      createIsolatedWebhookDeps(
        {},
        {
          fetchRazorpayPayment: async (pid) => ({
            id: pid,
            order_id: orderEvtFailId,
            amount: 150000,
            currency: 'INR',
            status: 'captured',
            amount_refunded: 0,
          }),
        }
      )
    );
    assert.equal(retryAfterEvtFailRes.status, 200);
    assert.equal(await TempPayment.countDocuments({ paymentId: payEvtFailId }), 1);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId: evtPersistFailId }), 1);

    // 15. Invalid or mismatched order/payment details rejected without marking event processed or saving Payment
    const badOrderId = 'order_mismatched_1';
    const badPayId = 'pay_mismatched_1';
    const mismatchRes = await handleRazorpayWebhook(
      makeWebhookRequest(makeCapturedPayload(badOrderId, badPayId), {
        eventId: 'evt_mismatched_1',
      }),
      createIsolatedWebhookDeps(
        {},
        {
          fetchRazorpayOrder: async (oid) => ({
            id: oid,
            amount: 100, // tampered ₹1 vs ₹1,500 product
            currency: 'INR',
            status: 'paid',
            notes: {
              itemType: 'product',
              itemId: PRODUCT_ID,
              userId: USER_ID,
              userEmail: 'alice@example.com',
            },
          }),
          fetchRazorpayPayment: async (pid) => ({
            id: pid,
            order_id: badOrderId,
            amount: 100,
            currency: 'INR',
            status: 'captured',
            amount_refunded: 0,
          }),
        }
      )
    );
    assert.equal(mismatchRes.status, 400);
    assert.equal(await TempPayment.countDocuments({ paymentId: badPayId }), 0);
    assert.equal(await TempWebhookEvent.countDocuments({ eventId: 'evt_mismatched_1' }), 0);
  });
});
