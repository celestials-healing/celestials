import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import mongoose, { type Connection, type Model } from 'mongoose';
import { NextRequest } from 'next/server';
import { PaymentSchema, type IPayment } from '../models/Payment';
import { PaymentOrderSchema, type IPaymentOrder } from '../models/PaymentOrder';
import {
  handleCreateRazorpayOrder,
  type PaymentOrderRecord,
  type RazorpayOrderDependencies,
} from '../lib/razorpay-order';
import {
  handleVerifyRazorpayPayment,
  settleVerifiedRazorpayPayment,
  type PaymentOrderRecordData,
  type PaymentRecordData,
  type RazorpayVerifyDependencies,
} from '../lib/razorpay-verify';

const TEMP_DB_NAME = `celestials_temp_test_batch3ea_${process.pid}_${Date.now()}`;
const TEMP_MONGO_URI = `mongodb://127.0.0.1:27017/${TEMP_DB_NAME}`;
const TEST_SECRET = 'temp_db_test_secret_key';
const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID = '507f1f77bcf86cd799439022';

function sign(orderId: string, paymentId: string): string {
  return crypto.createHmac('sha256', TEST_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
}

function makeVerifyReq(orderId: string, paymentId: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/razorpay/verify', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify({
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: sign(orderId, paymentId),
    }),
  });
}

describe('Payment & PaymentOrder models + isolated MongoDB settlement integrity', () => {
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

  it('creates approved indexes on Payment and PaymentOrder', async () => {
    const paymentIndexes = await TempPayment.collection.indexes();
    assert.deepEqual(
      paymentIndexes.map((idx) => idx.name).sort(),
      ['_id_', 'orderId_1', 'paymentId_1']
    );

    const paymentIdIdx = paymentIndexes.find((idx) => idx.name === 'paymentId_1');
    assert.equal(paymentIdIdx?.unique, true);

    const paymentOrderIdIdx = paymentIndexes.find((idx) => idx.name === 'orderId_1');
    assert.equal(paymentOrderIdIdx?.unique, true);
    assert.deepEqual(paymentOrderIdIdx?.partialFilterExpression, { status: 'SUCCESS' });

    const orderIndexes = await TempPaymentOrder.collection.indexes();
    assert.deepEqual(
      orderIndexes.map((idx) => idx.name).sort(),
      ['_id_', 'orderId_1', 'status_1_lastReconciledAt_1_createdAt_1']
    );
    const ledgerOrderIdIdx = orderIndexes.find((idx) => idx.name === 'orderId_1');
    assert.equal(ledgerOrderIdIdx?.unique, true);
  });

  it('supports historical Payment rows and enforces PaymentOrder uniqueness', async () => {
    const historical = await TempPayment.create({
      orderId: 'order_hist_1',
      paymentId: 'pay_hist_1',
      amount: 1200,
      userEmail: 'legacy@example.com',
      userName: 'Legacy User',
      status: 'SUCCESS',
    });
    assert.equal(historical.userId, undefined);
    assert.equal(historical.itemType, undefined);
    assert.equal(historical.itemId, undefined);

    await TempPaymentOrder.create({
      orderId: 'order_ledger_unique_1',
      userId: new mongoose.Types.ObjectId(USER_ID),
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });

    await assert.rejects(
      () =>
        TempPaymentOrder.create({
          orderId: 'order_ledger_unique_1',
          userId: new mongoose.Types.ObjectId(USER_ID),
          userEmail: 'alice@example.com',
          itemType: 'product',
          itemId: PRODUCT_ID,
          amountPaise: 150000,
          amountRupees: 1500,
          currency: 'INR',
          status: 'CREATED',
        }),
      (err: unknown) => (err as { code?: number }).code === 11000
    );
  });

  it('enforces unique paymentId and one SUCCESS payment per orderId under concurrent DB inserts', async () => {
    const duplicatePaymentResults = await Promise.allSettled([
      TempPayment.create({
        orderId: 'order_race_pay_1',
        paymentId: 'pay_race_unique',
        amount: 1500,
        userEmail: 'a@example.com',
        userName: 'User A',
        status: 'SUCCESS',
      }),
      TempPayment.create({
        orderId: 'order_race_pay_2',
        paymentId: 'pay_race_unique',
        amount: 1500,
        userEmail: 'b@example.com',
        userName: 'User B',
        status: 'SUCCESS',
      }),
    ]);

    assert.equal(duplicatePaymentResults.filter((r) => r.status === 'fulfilled').length, 1);
    const payRejected = duplicatePaymentResults.filter((r) => r.status === 'rejected');
    assert.equal(payRejected.length, 1);
    assert.equal((payRejected[0].reason as { code?: number }).code, 11000);

    const duplicateOrderResults = await Promise.allSettled([
      TempPayment.create({
        orderId: 'order_single_success',
        paymentId: 'pay_order_claim_1',
        amount: 1500,
        userEmail: 'a@example.com',
        userName: 'User A',
        status: 'SUCCESS',
      }),
      TempPayment.create({
        orderId: 'order_single_success',
        paymentId: 'pay_order_claim_2',
        amount: 1500,
        userEmail: 'a@example.com',
        userName: 'User A',
        status: 'SUCCESS',
      }),
    ]);

    assert.equal(duplicateOrderResults.filter((r) => r.status === 'fulfilled').length, 1);
    const orderRejected = duplicateOrderResults.filter((r) => r.status === 'rejected');
    assert.equal(orderRejected.length, 1);
    assert.equal((orderRejected[0].reason as { code?: number }).code, 11000);
  });

  it('persists PaymentOrder during order creation and settles Payment + PaymentOrder end-to-end', async () => {
    const orderId = 'order_e2e_ledger_1';
    const paymentId = 'pay_e2e_ledger_1';

    const orderDeps: Partial<RazorpayOrderDependencies> = {
      getUserFromRequest: async () => ({
        userId: USER_ID,
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Sharma',
        isVerified: true,
        sessionId: 'd'.repeat(64),
        tokenType: 'access',
      }),
      connectDb: async () => conn,
      enforceOrderRateLimit: async () => null,
      findUserById: async () => ({
        _id: USER_ID,
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Sharma',
      }),
      findProductById: async () => ({
        _id: PRODUCT_ID,
        name: 'Crystal',
        onSale: 'No',
        price: 1500,
        priceDrop: 0,
      }),
      getRazorpayCredentials: () => ({ keyId: 'rzp_test_id', keySecret: TEST_SECRET }),
      createGatewayOrder: async (options) => ({
        id: orderId,
        amount: options.amount,
        currency: options.currency,
        receipt: options.receipt,
        status: 'created',
      }),
      savePaymentOrder: async (input) => {
        const created = await TempPaymentOrder.create(input);
        const plain = created.toObject() as PaymentOrderRecord & { __v?: unknown };
        delete plain.__v;
        return plain;
      },
    };

    const orderReq = new NextRequest('http://localhost:3000/api/razorpay/order', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ itemType: 'product', itemId: PRODUCT_ID }),
    });
    const orderRes = await handleCreateRazorpayOrder(orderReq, orderDeps);
    assert.equal(orderRes.status, 200);

    const createdLedger = await TempPaymentOrder.findOne({ orderId }).lean();
    assert.ok(createdLedger);
    assert.equal(createdLedger.status, 'CREATED');
    assert.equal(createdLedger.amountPaise, 150000);
    assert.equal(String(createdLedger.userId), USER_ID);
    assert.equal(createdLedger.itemType, 'product');
    assert.equal(createdLedger.itemId, PRODUCT_ID);

    const makeVerifyDeps = (
      overrides: Partial<RazorpayVerifyDependencies> = {}
    ): Partial<RazorpayVerifyDependencies> => ({
      enforceVerifyRateLimit: async () => null,
      getUserFromRequest: async () => ({
        userId: USER_ID,
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Sharma',
        isVerified: true,
        sessionId: 'd'.repeat(64),
        tokenType: 'access',
      }),
      connectDb: async () => conn,
      findUserById: async () => ({
        _id: USER_ID,
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Sharma',
      }),
      findProductById: async () => ({
        _id: PRODUCT_ID,
        name: 'Crystal',
        onSale: 'No',
        price: 1500,
        priceDrop: 0,
      }),
      getRazorpayCredentials: () => ({ keyId: 'rzp_test_id', keySecret: TEST_SECRET }),
      fetchRazorpayOrder: async (reqOrderId) => ({
        id: reqOrderId,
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
      fetchRazorpayPayment: async (reqPayId) => ({
        id: reqPayId,
        order_id: orderId,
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
    });

    // Simulate partial failure during first verification (Payment succeeds, PaymentOrder update fails)
    await assert.rejects(() =>
      settleVerifiedRazorpayPayment(
        { orderId, paymentId },
        makeVerifyDeps({
          markPaymentOrderPaid: async () => {
            throw new Error('Simulated crash before PaymentOrder PAID update');
          },
        })
      )
    );
    assert.equal(await TempPayment.countDocuments({ paymentId }), 1);
    assert.equal((await TempPaymentOrder.findOne({ orderId }).lean())?.status, 'CREATED');

    // Retry (concurrently via browser verify & cookie-free reconciler) -> repairs PaymentOrder without duplicate Payment
    const [browserRes, reconcilerRes] = await Promise.all([
      handleVerifyRazorpayPayment(makeVerifyReq(orderId, paymentId), makeVerifyDeps()),
      settleVerifiedRazorpayPayment(
        { orderId, paymentId, reconciledAt: new Date() },
        makeVerifyDeps()
      ),
    ]);
    assert.equal(browserRes.status, 200);
    assert.equal(reconcilerRes.ok, true);
    assert.equal(await TempPayment.countDocuments({ paymentId }), 1);

    const settledOrder = await TempPaymentOrder.findOne({ orderId }).lean();
    assert.equal(settledOrder?.status, 'PAID');
    assert.equal(settledOrder?.paymentId, paymentId);

    // Different payment claiming the same paid order is rejected with 409
    const secondPayRes = await handleVerifyRazorpayPayment(
      makeVerifyReq(orderId, 'pay_e2e_ledger_second'),
      makeVerifyDeps({
        fetchRazorpayPayment: async (reqPayId) => ({
          id: reqPayId,
          order_id: orderId,
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      })
    );
    assert.equal(secondPayRes.status, 409);
    assert.equal(await TempPayment.countDocuments({ orderId, status: 'SUCCESS' }), 1);
  });
});
