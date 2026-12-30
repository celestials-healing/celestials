import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import type { JWTPayload } from '../lib/auth';
import {
  handleVerifyRazorpayPayment,
  settleVerifiedRazorpayPayment,
  type PaymentOrderRecordData,
  type PaymentRecordData,
  type RazorpayFetchedOrder,
  type RazorpayFetchedPayment,
  type RazorpayVerifyDependencies,
  type VerifyUserRecord,
} from '../lib/razorpay-verify';

const TEST_KEY_ID = 'rzp_test_key';
const TEST_KEY_SECRET = 'rzp_test_secret_12345';
const USER_A_ID = '507f1f77bcf86cd799439011';
const USER_B_ID = '507f1f77bcf86cd799439012';
const PRODUCT_ID = '507f1f77bcf86cd799439022';
const ORDER_ID = 'order_mock_001';
const PAYMENT_ID = 'pay_mock_001';

function signOrderPayment(orderId: string, paymentId: string, secret = TEST_KEY_SECRET): string {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function makeRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/razorpay/verify', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeAuthPayload(userId = USER_A_ID): JWTPayload {
  return {
    userId,
    email: 'claim@example.com',
    firstName: 'Token',
    lastName: 'Claim',
    isVerified: true,
    sessionId: 'b'.repeat(64),
    tokenType: 'access',
  };
}

function createHarness(
  overrides: Partial<RazorpayVerifyDependencies> = {},
  initialPayments: PaymentRecordData[] = [],
  initialOrders: PaymentOrderRecordData[] = []
) {
  const storedPayments: PaymentRecordData[] = [...initialPayments];
  const storedOrders: PaymentOrderRecordData[] = [...initialOrders];
  let gatewayFetchCount = 0;
  let saveCallCount = 0;

  const userA: VerifyUserRecord = {
    _id: USER_A_ID,
    email: 'alice@example.com',
    firstName: 'Alice',
    lastName: 'Sharma',
  };

  const userB: VerifyUserRecord = {
    _id: USER_B_ID,
    email: 'bob@example.com',
    firstName: 'Bob',
    lastName: 'Verma',
  };

  const defaultOrder: RazorpayFetchedOrder = {
    id: ORDER_ID,
    amount: 150000,
    currency: 'INR',
    status: 'paid',
    notes: {
      itemType: 'product',
      itemId: PRODUCT_ID,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
    },
  };

  const defaultPayment: RazorpayFetchedPayment = {
    id: PAYMENT_ID,
    order_id: ORDER_ID,
    amount: 150000,
    currency: 'INR',
    status: 'captured',
    amount_refunded: 0,
  };

  const deps: Partial<RazorpayVerifyDependencies> = {
    getUserFromRequest: async () => makeAuthPayload(USER_A_ID),
    enforceVerifyRateLimit: async () => null,
    connectDb: async () => undefined,
    findUserById: async (id) => {
      if (id === USER_A_ID) return userA;
      if (id === USER_B_ID) return userB;
      return null;
    },
    findProductById: async (id) =>
      id === PRODUCT_ID
        ? { _id: PRODUCT_ID, name: 'Quartz Stone', onSale: 'No', price: 1500, priceDrop: 0 }
        : null,
    findCourseById: async () => null,
    getRazorpayCredentials: () => ({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET }),
    fetchRazorpayOrder: async () => {
      gatewayFetchCount += 1;
      return defaultOrder;
    },
    fetchRazorpayPayment: async () => {
      gatewayFetchCount += 1;
      return defaultPayment;
    },
    findPaymentByPaymentId: async (paymentId) =>
      storedPayments.find((p) => p.paymentId === paymentId) ?? null,
    findPaymentByOrderId: async (orderId) =>
      storedPayments.find((p) => p.orderId === orderId && p.status === 'SUCCESS') ?? null,
    saveVerifiedPayment: async (input) => {
      saveCallCount += 1;
      // Yield a microtask to test concurrent interleaving behavior
      await Promise.resolve();
      const existing = storedPayments.find((p) => p.paymentId === input.paymentId);
      if (existing) {
        return existing;
      }
      const saved: PaymentRecordData = {
        _id: `pay_doc_${storedPayments.length + 1}`,
        ...input,
        createdAt: new Date().toISOString(),
      };
      storedPayments.push(saved);
      return saved;
    },
    findPaymentOrderByOrderId: async (orderId) =>
      storedOrders.find((o) => o.orderId === orderId) ?? null,
    markPaymentOrderPaid: async ({ orderId, paymentId, reconciledAt }) => {
      const idx = storedOrders.findIndex((o) => o.orderId === orderId);
      if (idx === -1) return null;
      const existing = storedOrders[idx];
      if (existing.status === 'PAID' && existing.paymentId && existing.paymentId !== paymentId) {
        return existing;
      }
      const updated: PaymentOrderRecordData = {
        ...existing,
        status: 'PAID',
        paymentId,
        ...(reconciledAt ? { reconciledAt } : {}),
      };
      storedOrders[idx] = updated;
      return updated;
    },
    ...overrides,
  };

  return {
    deps,
    storedPayments,
    storedOrders,
    getGatewayFetchCount: () => gatewayFetchCount,
    getSaveCallCount: () => saveCallCount,
  };
}

describe('handleVerifyRazorpayPayment', () => {
  it('rejects anonymous and missing-user verification requests with 401', async () => {
    const anon = createHarness({ getUserFromRequest: async () => null });
    const anonRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      anon.deps
    );
    assert.equal(anonRes.status, 401);
    assert.equal(anon.getGatewayFetchCount(), 0);
    assert.equal(anon.storedPayments.length, 0);

    const missingUser = createHarness({ findUserById: async () => null });
    const missingRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      missingUser.deps
    );
    assert.equal(missingRes.status, 401);
    assert.equal(missingUser.getGatewayFetchCount(), 0);
  });

  it('rejects malformed JSON and missing/invalid verification parameters with 400', async () => {
    const harness = createHarness();
    const badPayloads: unknown[] = [
      '{not-json',
      [],
      {},
      { razorpay_order_id: '', razorpay_payment_id: PAYMENT_ID, razorpay_signature: 'a'.repeat(64) },
      { razorpay_order_id: ORDER_ID, razorpay_payment_id: 'bad id with space', razorpay_signature: 'a'.repeat(64) },
      { razorpay_order_id: ORDER_ID, razorpay_payment_id: PAYMENT_ID, razorpay_signature: '' },
    ];

    for (const payload of badPayloads) {
      const res = await handleVerifyRazorpayPayment(makeRequest(payload), harness.deps);
      assert.equal(res.status, 400);
    }
    assert.equal(harness.getGatewayFetchCount(), 0);
    assert.equal(harness.storedPayments.length, 0);
  });

  it('rejects invalid signatures before calling Razorpay or saving payments', async () => {
    const harness = createHarness();
    const wrongSig = signOrderPayment(ORDER_ID, PAYMENT_ID, 'wrong_secret');
    const nonHexSig = 'not-a-valid-hex-signature';

    for (const sig of [wrongSig, nonHexSig]) {
      const res = await handleVerifyRazorpayPayment(
        makeRequest({
          razorpay_order_id: ORDER_ID,
          razorpay_payment_id: PAYMENT_ID,
          razorpay_signature: sig,
        }),
        harness.deps
      );
      assert.equal(res.status, 400);
    }
    assert.equal(harness.getGatewayFetchCount(), 0);
    assert.equal(harness.storedPayments.length, 0);
  });

  it('rejects valid signature when payment belongs to a different order', async () => {
    const harness = createHarness({
      fetchRazorpayPayment: async () => ({
        id: PAYMENT_ID,
        order_id: 'order_different_999',
        amount: 150000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });

    const res = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      harness.deps
    );
    assert.equal(res.status, 400);
    assert.equal(harness.storedPayments.length, 0);
  });

  it('rejects payment amount mismatch and order amount mismatch against authoritative price', async () => {
    const paymentMismatch = createHarness({
      fetchRazorpayPayment: async () => ({
        id: PAYMENT_ID,
        order_id: ORDER_ID,
        amount: 100, // ₹1 instead of ₹1,500
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });
    const payMismatchRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      paymentMismatch.deps
    );
    assert.equal(payMismatchRes.status, 400);
    assert.equal(paymentMismatch.storedPayments.length, 0);

    const orderMismatch = createHarness({
      fetchRazorpayOrder: async () => ({
        id: ORDER_ID,
        amount: 100, // ₹1 order vs ₹1,500 product in DB
        currency: 'INR',
        status: 'paid',
        notes: {
          itemType: 'product',
          itemId: PRODUCT_ID,
          userId: USER_A_ID,
          userEmail: 'alice@example.com',
        },
      }),
      fetchRazorpayPayment: async () => ({
        id: PAYMENT_ID,
        order_id: ORDER_ID,
        amount: 100,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });
    const orderMismatchRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      orderMismatch.deps
    );
    assert.equal(orderMismatchRes.status, 400);
    assert.equal(orderMismatch.storedPayments.length, 0);
  });

  it('rejects order belonging to another user with 403', async () => {
    const harness = createHarness({
      getUserFromRequest: async () => makeAuthPayload(USER_B_ID),
    });

    const res = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      harness.deps
    );
    assert.equal(res.status, 403);
    assert.equal(harness.storedPayments.length, 0);
  });

  it('rejects failed, authorized (uncaptured), created, or refunded payments', async () => {
    const badStates: Array<Partial<RazorpayFetchedPayment>> = [
      { status: 'failed' },
      { status: 'authorized' },
      { status: 'created' },
      { status: 'refunded' },
      { status: 'captured', amount_refunded: 100 },
    ];

    for (const badState of badStates) {
      const harness = createHarness({
        fetchRazorpayPayment: async () => ({
          id: PAYMENT_ID,
          order_id: ORDER_ID,
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
          ...badState,
        }),
      });
      const res = await handleVerifyRazorpayPayment(
        makeRequest({
          razorpay_order_id: ORDER_ID,
          razorpay_payment_id: PAYMENT_ID,
          razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
        }),
        harness.deps
      );
      assert.equal(res.status, 400);
      assert.equal(harness.storedPayments.length, 0);
    }
  });

  it('records valid payment using only verified server values and ignores tampered client user/amount/item', async () => {
    const harness = createHarness();
    const res = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
        amount: 99999999,
        status: 'FAILED',
        userId: USER_B_ID,
        itemType: 'course',
        itemId: 'spoofed-item',
        user: {
          name: 'Spoofed Name',
          email: 'attacker@evil.example',
        },
      }),
      harness.deps
    );
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.equal(harness.storedPayments.length, 1);
    assert.equal(data.payment.orderId, ORDER_ID);
    assert.equal(data.payment.paymentId, PAYMENT_ID);
    assert.equal(data.payment.amount, 1500);
    assert.equal(data.payment.userId, USER_A_ID);
    assert.equal(data.payment.userEmail, 'alice@example.com');
    assert.equal(data.payment.userName, 'Alice Sharma');
    assert.equal(data.payment.itemType, 'product');
    assert.equal(data.payment.itemId, PRODUCT_ID);
    assert.equal(data.payment.status, 'SUCCESS');
  });

  it('supports idempotent retry against historical records without optional fields and rejects conflicting item/user', async () => {
    const historicalPayment: PaymentRecordData = {
      _id: 'pay_doc_hist',
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      amount: 1500,
      userEmail: 'alice@example.com',
      userName: 'Alice Sharma',
      status: 'SUCCESS',
    };
    const historicalHarness = createHarness({}, [historicalPayment]);
    const histRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      historicalHarness.deps
    );
    const histData = await histRes.json();
    assert.equal(histRes.status, 200);
    assert.equal(histData.payment._id, 'pay_doc_hist');
    assert.equal(historicalHarness.getSaveCallCount(), 0);

    const conflictingItemPayment: PaymentRecordData = {
      _id: 'pay_doc_conflict',
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      amount: 1500,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      userName: 'Alice Sharma',
      itemType: 'product',
      itemId: '507f1f77bcf86cd799439099',
      status: 'SUCCESS',
    };
    const conflictHarness = createHarness({}, [conflictingItemPayment]);
    const conflictRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      conflictHarness.deps
    );
    assert.equal(conflictRes.status, 409);
  });

  it('handles database duplicate-key (11000) errors cleanly for paymentId and orderId unique indexes', async () => {
    const dupPaymentMatch: PaymentRecordData = {
      _id: 'pay_doc_winner',
      orderId: ORDER_ID,
      paymentId: PAYMENT_ID,
      amount: 1500,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      userName: 'Alice Sharma',
      itemType: 'product',
      itemId: PRODUCT_ID,
      status: 'SUCCESS',
    };

    let byPaymentCalls = 0;
    const idempotentRace = createHarness({
      findPaymentByPaymentId: async () => {
        byPaymentCalls += 1;
        return byPaymentCalls === 1 ? null : dupPaymentMatch;
      },
      saveVerifiedPayment: async () => {
        throw Object.assign(new Error('E11000 duplicate key error on paymentId'), { code: 11000 });
      },
    });
    const idemRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      idempotentRace.deps
    );
    const idemData = await idemRes.json();
    assert.equal(idemRes.status, 200);
    assert.equal(idemData.payment._id, 'pay_doc_winner');

    let byOrderCalls = 0;
    const orderCollision = createHarness({
      findPaymentByOrderId: async () => {
        byOrderCalls += 1;
        return byOrderCalls === 1
          ? null
          : { ...dupPaymentMatch, paymentId: 'pay_other_winning_tx' };
      },
      saveVerifiedPayment: async () => {
        throw Object.assign(new Error('E11000 duplicate key error on orderId'), { code: 11000 });
      },
    });
    const orderCollisionRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
      }),
      orderCollision.deps
    );
    const orderCollisionData = await orderCollisionRes.json();
    assert.equal(orderCollisionRes.status, 409);
    assert.equal(orderCollisionData.success, false);
  });

  it('is idempotent on repeated verification and prevents duplicates on concurrent requests', async () => {
    const reqBody = {
      razorpay_order_id: ORDER_ID,
      razorpay_payment_id: PAYMENT_ID,
      razorpay_signature: signOrderPayment(ORDER_ID, PAYMENT_ID),
    };

    // Concurrent verification
    const concurrent = createHarness();
    const [res1, res2] = await Promise.all([
      handleVerifyRazorpayPayment(makeRequest(reqBody), concurrent.deps),
      handleVerifyRazorpayPayment(makeRequest(reqBody), concurrent.deps),
    ]);
    const data1 = await res1.json();
    const data2 = await res2.json();

    assert.equal(res1.status, 200);
    assert.equal(res2.status, 200);
    assert.equal(concurrent.storedPayments.length, 1);
    assert.equal(concurrent.getSaveCallCount(), 1);
    assert.equal(data1.payment._id, data2.payment._id);

    // Repeated verification after already stored
    const res3 = await handleVerifyRazorpayPayment(makeRequest(reqBody), concurrent.deps);
    const data3 = await res3.json();
    assert.equal(res3.status, 200);
    assert.equal(concurrent.storedPayments.length, 1);
    assert.equal(concurrent.getSaveCallCount(), 1);
    assert.equal(data3.payment._id, data1.payment._id);
  });

  it('rejects replayed paymentId against a different order or user with 409', async () => {
    const existingRecord: PaymentRecordData = {
      _id: 'pay_doc_existing',
      orderId: 'order_original_777',
      paymentId: PAYMENT_ID,
      amount: 1500,
      userEmail: 'alice@example.com',
      userName: 'Alice Sharma',
      status: 'SUCCESS',
    };

    const replayDiffOrder = createHarness(
      {
        fetchRazorpayOrder: async () => ({
          id: 'order_new_888',
          amount: 150000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'product',
            itemId: PRODUCT_ID,
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: PAYMENT_ID,
          order_id: 'order_new_888',
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      },
      [existingRecord]
    );

    const diffOrderRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: 'order_new_888',
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: signOrderPayment('order_new_888', PAYMENT_ID),
      }),
      replayDiffOrder.deps
    );
    assert.equal(diffOrderRes.status, 409);
    assert.equal(replayDiffOrder.storedPayments.length, 1);
    assert.equal(replayDiffOrder.getSaveCallCount(), 0);

    // Same order ID already settled by a different payment ID
    const diffPaymentForOrder = createHarness(
      {
        fetchRazorpayOrder: async () => ({
          id: 'order_original_777',
          amount: 150000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'product',
            itemId: PRODUCT_ID,
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: 'pay_second_attempt',
          order_id: 'order_original_777',
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      },
      [existingRecord]
    );
    const diffPayRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: 'order_original_777',
        razorpay_payment_id: 'pay_second_attempt',
        razorpay_signature: signOrderPayment('order_original_777', 'pay_second_attempt'),
      }),
      diffPaymentForOrder.deps
    );
    assert.equal(diffPayRes.status, 409);
    assert.equal(diffPaymentForOrder.storedPayments.length, 1);
    assert.equal(diffPaymentForOrder.getSaveCallCount(), 0);
  });

  it('handles Razorpay API failures and missing credentials safely without leaking secrets', async () => {
    const gatewayDown = createHarness({
      fetchRazorpayOrder: async () => {
        throw new Error(`Gateway timeout using secret=${TEST_KEY_SECRET}`);
      },
    });
    const sig = signOrderPayment(ORDER_ID, PAYMENT_ID);
    const downRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: sig,
      }),
      gatewayDown.deps
    );
    const downText = await downRes.text();
    assert.equal(downRes.status, 502);
    assert.equal(downText.includes(TEST_KEY_SECRET), false);
    assert.equal(downText.includes(sig), false);
    assert.equal(gatewayDown.storedPayments.length, 0);

    const noCreds = createHarness({
      getRazorpayCredentials: () => ({ keyId: null, keySecret: null }),
    });
    const noCredsRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: ORDER_ID,
        razorpay_payment_id: PAYMENT_ID,
        razorpay_signature: sig,
      }),
      noCreds.deps
    );
    assert.equal(noCredsRes.status, 500);
    assert.equal(noCreds.storedPayments.length, 0);
  });

  it('settles without browser cookies via shared helper and updates PaymentOrder to PAID', async () => {
    const orderRecord: PaymentOrderRecordData = {
      _id: 'po_shared_1',
      orderId: ORDER_ID,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    };
    const harness = createHarness({}, [], [orderRecord]);
    const reconciledAt = new Date('2026-12-22T06:00:00.000Z');

    const first = await settleVerifiedRazorpayPayment(
      { orderId: ORDER_ID, paymentId: PAYMENT_ID, reconciledAt },
      harness.deps
    );
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.equal(first.alreadySettled, false);
      assert.equal(first.payment.userEmail, 'alice@example.com');
      assert.equal(first.paymentOrder?.status, 'PAID');
      assert.equal(first.paymentOrder?.paymentId, PAYMENT_ID);
    }
    assert.equal(harness.storedOrders[0].status, 'PAID');
    assert.equal(harness.storedPayments.length, 1);

    const repeat = await settleVerifiedRazorpayPayment(
      { orderId: ORDER_ID, paymentId: PAYMENT_ID },
      harness.deps
    );
    assert.equal(repeat.ok, true);
    if (repeat.ok) {
      assert.equal(repeat.alreadySettled, true);
    }
    assert.equal(harness.storedPayments.length, 1);
  });

  it('rejects conflicting stored PaymentOrder details and recovers safely from partial failure', async () => {
    const mismatchedAmountOrder: PaymentOrderRecordData = {
      _id: 'po_mismatch',
      orderId: ORDER_ID,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 99900,
      amountRupees: 999,
      currency: 'INR',
      status: 'CREATED',
    };
    const mismatchHarness = createHarness({}, [], [mismatchedAmountOrder]);
    const mismatchRes = await settleVerifiedRazorpayPayment(
      { orderId: ORDER_ID, paymentId: PAYMENT_ID },
      mismatchHarness.deps
    );
    assert.equal(mismatchRes.ok, false);
    if (!mismatchRes.ok) {
      assert.equal(mismatchRes.status, 400);
    }
    assert.equal(mismatchHarness.storedPayments.length, 0);

    // Simulate failure between Payment creation and PaymentOrder update, then safe retry
    const orderForRetry: PaymentOrderRecordData = {
      _id: 'po_partial_1',
      orderId: ORDER_ID,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    };
    let shouldFailOrderUpdate = true;
    const partialHarness = createHarness(
      {
        markPaymentOrderPaid: async ({ orderId, paymentId }) => {
          if (shouldFailOrderUpdate) {
            throw new Error('Transient DB error updating PaymentOrder');
          }
          orderForRetry.status = 'PAID';
          orderForRetry.paymentId = paymentId;
          assert.equal(orderId, ORDER_ID);
          return { ...orderForRetry };
        },
      },
      [],
      [orderForRetry]
    );

    await assert.rejects(() =>
      settleVerifiedRazorpayPayment(
        { orderId: ORDER_ID, paymentId: PAYMENT_ID },
        partialHarness.deps
      )
    );
    assert.equal(partialHarness.storedPayments.length, 1);
    assert.equal(orderForRetry.status, 'CREATED');

    // Retry once transient error clears -> repairs PaymentOrder without duplicating Payment
    shouldFailOrderUpdate = false;
    const recovered = await settleVerifiedRazorpayPayment(
      { orderId: ORDER_ID, paymentId: PAYMENT_ID },
      partialHarness.deps
    );
    assert.equal(recovered.ok, true);
    if (recovered.ok) {
      assert.equal(recovered.alreadySettled, true);
      assert.equal(recovered.paymentOrder?.status, 'PAID');
      assert.equal(recovered.paymentOrder?.paymentId, PAYMENT_ID);
    }
    assert.equal(partialHarness.storedPayments.length, 1);
    assert.equal(orderForRetry.status, 'PAID');
  });

  it('settles legitimate product and course payments even if catalog prices change after PaymentOrder creation', async () => {
    // Product price changed from ₹1,500 -> ₹2,500 in DB after order creation
    const lockedProductOrder: PaymentOrderRecordData = {
      _id: 'po_locked_prod',
      orderId: ORDER_ID,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    };
    const productChangedHarness = createHarness(
      {
        findProductById: async () => ({
          _id: PRODUCT_ID,
          name: 'Quartz Stone',
          onSale: 'No',
          price: 2500,
          priceDrop: 0,
        }),
      },
      [],
      [lockedProductOrder]
    );
    const prodSettlement = await settleVerifiedRazorpayPayment(
      { orderId: ORDER_ID, paymentId: PAYMENT_ID },
      productChangedHarness.deps
    );
    assert.equal(prodSettlement.ok, true);
    if (prodSettlement.ok) {
      assert.equal(prodSettlement.payment.amount, 1500);
      assert.equal(prodSettlement.paymentOrder?.status, 'PAID');
    }

    // Course price changed from ₹5,000 -> ₹7,500 in DB after order creation
    const courseId = '507f1f77bcf86cd799439044';
    const courseOrderId = 'order_locked_course_1';
    const coursePayId = 'pay_locked_course_1';
    const lockedCourseOrder: PaymentOrderRecordData = {
      _id: 'po_locked_course',
      orderId: courseOrderId,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'course',
      itemId: courseId,
      amountPaise: 500000,
      amountRupees: 5000,
      currency: 'INR',
      status: 'CREATED',
    };
    const courseChangedHarness = createHarness(
      {
        findCourseById: async () => ({
          _id: courseId,
          title: 'Reiki Master',
          originalPrice: 9000,
          discountedPrice: 7500,
        }),
        fetchRazorpayOrder: async () => ({
          id: courseOrderId,
          amount: 500000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'course',
            itemId: courseId,
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: coursePayId,
          order_id: courseOrderId,
          amount: 500000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      },
      [],
      [lockedCourseOrder]
    );
    const courseSettlement = await settleVerifiedRazorpayPayment(
      { orderId: courseOrderId, paymentId: coursePayId },
      courseChangedHarness.deps
    );
    assert.equal(courseSettlement.ok, true);
    if (courseSettlement.ok) {
      assert.equal(courseSettlement.payment.amount, 5000);
      assert.equal(courseSettlement.payment.itemType, 'course');
      assert.equal(courseSettlement.paymentOrder?.status, 'PAID');
    }
  });

  it('rejects orphaned orders without PaymentOrder unless identity, ownership, and live DB pricing validate', async () => {
    // Orphaned order with arbitrary/tampered amount vs DB price must be rejected
    const arbitraryOrphanHarness = createHarness({
      findPaymentOrderByOrderId: async () => null,
      fetchRazorpayOrder: async () => ({
        id: ORDER_ID,
        amount: 100, // notes claim product ₹1,500 but gateway order is ₹1
        currency: 'INR',
        status: 'paid',
        notes: {
          itemType: 'product',
          itemId: PRODUCT_ID,
          userId: USER_A_ID,
          userEmail: 'alice@example.com',
        },
      }),
      fetchRazorpayPayment: async () => ({
        id: PAYMENT_ID,
        order_id: ORDER_ID,
        amount: 100,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });
    const rejectedOrphan = await settleVerifiedRazorpayPayment(
      { orderId: ORDER_ID, paymentId: PAYMENT_ID },
      arbitraryOrphanHarness.deps
    );
    assert.equal(rejectedOrphan.ok, false);
    if (!rejectedOrphan.ok) {
      assert.equal(rejectedOrphan.status, 400);
    }
    assert.equal(arbitraryOrphanHarness.storedPayments.length, 0);

    // Orphaned order missing notes metadata cannot bypass validation
    const missingNotesHarness = createHarness({
      findPaymentOrderByOrderId: async () => null,
      fetchRazorpayOrder: async () => ({
        id: ORDER_ID,
        amount: 150000,
        currency: 'INR',
        status: 'paid',
        notes: { userId: USER_A_ID },
      }),
    });
    const rejectedMissingNotes = await settleVerifiedRazorpayPayment(
      { orderId: ORDER_ID, paymentId: PAYMENT_ID },
      missingNotesHarness.deps
    );
    assert.equal(rejectedMissingNotes.ok, false);
    assert.equal(missingNotesHarness.storedPayments.length, 0);
  });

  it('resolves DB services first for orphaned orders and confirmation emails, while locking PaymentOrder prices', async () => {
    const customSvcId = '507f1f77bcf86cd799439888';
    const orderId = 'order_db_svc_1';
    const payId = 'pay_db_svc_1';
    const sentEmails: Array<{ itemName: string; itemId?: string }> = [];

    const lockedDbServiceOrder: PaymentOrderRecordData = {
      orderId,
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'reiki-service',
      itemId: customSvcId,
      amountPaise: 650000, // Locked at ₹6,500 before admin edited DB price to ₹9,000
      amountRupees: 6500,
      currency: 'INR',
      status: 'CREATED',
    };

    const lockedHarness = createHarness(
      {
        findServiceByIdentifier: async (id) =>
          id === customSvcId
            ? {
                _id: customSvcId,
                catalogId: null,
                title: 'Edited DB Aura Session Title',
                category: 'Reiki',
                pricingMode: 'fixed',
                price: 9000,
                isActive: false, // Archived after purchase started
              }
            : null,
        fetchRazorpayOrder: async () => ({
          id: orderId,
          amount: 650000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'reiki-service',
            itemId: customSvcId,
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: payId,
          order_id: orderId,
          amount: 650000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
        sendPurchaseConfirmationEmail: async (input) => {
          sentEmails.push({ itemName: input.itemName ?? '' });
          return true;
        },
        markConfirmationEmailSent: async () => undefined,
      },
      [],
      [lockedDbServiceOrder]
    );

    const lockedRes = await settleVerifiedRazorpayPayment(
      { orderId, paymentId: payId },
      lockedHarness.deps
    );
    assert.equal(lockedRes.ok, true);
    if (lockedRes.ok) {
      assert.equal(lockedRes.payment.amount, 6500);
      assert.equal(lockedRes.paymentOrder?.status, 'PAID');
    }
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].itemName, 'Edited DB Aura Session Title');

    // Orphaned order without PaymentOrder resolves custom DB service (including archived) first
    const orphanDbHarness = createHarness({
      findPaymentOrderByOrderId: async () => null,
      findServiceByIdentifier: async (id) =>
        id === 'astrology-core-vedic-astrology-consultations'
          ? {
              _id: '507f1f77bcf86cd799439889',
              catalogId: 'astrology-core-vedic-astrology-consultations',
              title: 'Vedic Astrology DB Edition',
              category: 'Astrology',
              pricingMode: 'fixed',
              price: 25000, // Edited DB price
              isActive: false,
            }
          : null,
      fetchRazorpayOrder: async () => ({
        id: 'order_orphan_db_svc',
        amount: 2500000,
        currency: 'INR',
        status: 'paid',
        notes: {
          itemType: 'astrology-service',
          itemId: 'astrology-core-vedic-astrology-consultations',
          userId: USER_A_ID,
          userEmail: 'alice@example.com',
        },
      }),
      fetchRazorpayPayment: async () => ({
        id: 'pay_orphan_db_svc',
        order_id: 'order_orphan_db_svc',
        amount: 2500000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
      sendPurchaseConfirmationEmail: async (input) => {
        sentEmails.push({ itemName: input.itemName ?? '' });
        return true;
      },
      markConfirmationEmailSent: async () => undefined,
    });

    const orphanRes = await settleVerifiedRazorpayPayment(
      { orderId: 'order_orphan_db_svc', paymentId: 'pay_orphan_db_svc' },
      orphanDbHarness.deps
    );
    assert.equal(orphanRes.ok, true);
    if (orphanRes.ok) {
      assert.equal(orphanRes.payment.amount, 25000);
    }
    assert.equal(sentEmails[1].itemName, 'Vedic Astrology DB Edition');
  });

  it('Prompt 10 scenarios: lowered/deleted locked PaymentOrder settles, while drifted/unavailable orphaned orders fail closed', async () => {
    const customSvcId = '507f1f77bcf86cd799439777';

    // Scenario 3: Price decreased after PaymentOrder creation still settles at locked ₹6,500
    const decreasedOrder: PaymentOrderRecordData = {
      orderId: 'order_locked_decreased',
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'reiki-service',
      itemId: customSvcId,
      amountPaise: 650000,
      amountRupees: 6500,
      currency: 'INR',
      status: 'CREATED',
    };
    const decreasedHarness = createHarness(
      {
        findServiceByIdentifier: async () => ({
          _id: customSvcId,
          catalogId: null,
          title: 'Discounted Later Aura Service',
          category: 'Reiki',
          pricingMode: 'fixed',
          price: 3000,
          isActive: true,
        }),
        fetchRazorpayOrder: async () => ({
          id: 'order_locked_decreased',
          amount: 650000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'reiki-service',
            itemId: customSvcId,
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: 'pay_locked_decreased',
          order_id: 'order_locked_decreased',
          amount: 650000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      },
      [],
      [decreasedOrder]
    );
    const decreasedRes = await settleVerifiedRazorpayPayment(
      { orderId: 'order_locked_decreased', paymentId: 'pay_locked_decreased' },
      decreasedHarness.deps
    );
    assert.equal(decreasedRes.ok, true);
    if (decreasedRes.ok) {
      assert.equal(decreasedRes.payment.amount, 6500);
    }

    // Scenario 5: Deleted DB service after PaymentOrder creation still settles at locked ₹6,500 with safe email label fallback
    const deletedLockedEmails: string[] = [];
    const deletedLockedOrder: PaymentOrderRecordData = {
      orderId: 'order_locked_deleted',
      userId: USER_A_ID,
      userEmail: 'alice@example.com',
      itemType: 'reiki-service',
      itemId: customSvcId,
      amountPaise: 650000,
      amountRupees: 6500,
      currency: 'INR',
      status: 'CREATED',
    };
    const deletedLockedHarness = createHarness(
      {
        findServiceByIdentifier: async () => null,
        fetchRazorpayOrder: async () => ({
          id: 'order_locked_deleted',
          amount: 650000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'reiki-service',
            itemId: customSvcId,
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: 'pay_locked_deleted',
          order_id: 'order_locked_deleted',
          amount: 650000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
        sendPurchaseConfirmationEmail: async (input) => {
          deletedLockedEmails.push(input.itemName ?? '');
          return true;
        },
        markConfirmationEmailSent: async () => undefined,
      },
      [],
      [deletedLockedOrder]
    );
    const deletedLockedRes = await settleVerifiedRazorpayPayment(
      { orderId: 'order_locked_deleted', paymentId: 'pay_locked_deleted' },
      deletedLockedHarness.deps
    );
    assert.equal(deletedLockedRes.ok, true);
    assert.deepEqual(deletedLockedEmails, ['Reiki Healing Service']);

    // Scenarios 7/8/9: Missing PaymentOrder with lower OR higher current DB price fails closed (400)
    for (const currentDbPrice of [30000, 49000]) {
      const driftedOrphanHarness = createHarness({
        findPaymentOrderByOrderId: async () => null,
        findServiceByIdentifier: async () => ({
          _id: '507f1f77bcf86cd799439101',
          catalogId: 'reiki-training-reiki-level-1-2',
          title: 'Reiki Level 1 & 2',
          category: 'Reiki',
          pricingMode: 'fixed',
          price: currentDbPrice,
          isActive: true,
        }),
        fetchRazorpayOrder: async () => ({
          id: `order_orphan_drift_${currentDbPrice}`,
          amount: 4400000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'reiki-service',
            itemId: 'reiki-training-reiki-level-1-2',
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: `pay_orphan_drift_${currentDbPrice}`,
          order_id: `order_orphan_drift_${currentDbPrice}`,
          amount: 4400000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      });
      const res = await settleVerifiedRazorpayPayment(
        { orderId: `order_orphan_drift_${currentDbPrice}`, paymentId: `pay_orphan_drift_${currentDbPrice}` },
        driftedOrphanHarness.deps
      );
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.status, 400);
      assert.equal(driftedOrphanHarness.storedPayments.length, 0);
    }

    // Scenario 10 & 11: Orphaned deleted custom _id-only service fails closed (400); seeded static fallback rejects mismatch and settles exact historical match
    const orphanDeletedCustomHarness = createHarness({
      findPaymentOrderByOrderId: async () => null,
      findServiceByIdentifier: async () => null,
      fetchRazorpayOrder: async () => ({
        id: 'order_orphan_deleted_custom',
        amount: 650000,
        currency: 'INR',
        status: 'paid',
        notes: {
          itemType: 'reiki-service',
          itemId: customSvcId,
          userId: USER_A_ID,
          userEmail: 'alice@example.com',
        },
      }),
      fetchRazorpayPayment: async () => ({
        id: 'pay_orphan_deleted_custom',
        order_id: 'order_orphan_deleted_custom',
        amount: 650000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });
    const orphanDeletedCustomRes = await settleVerifiedRazorpayPayment(
      { orderId: 'order_orphan_deleted_custom', paymentId: 'pay_orphan_deleted_custom' },
      orphanDeletedCustomHarness.deps
    );
    assert.equal(orphanDeletedCustomRes.ok, false);
    if (!orphanDeletedCustomRes.ok) assert.equal(orphanDeletedCustomRes.status, 400);
    assert.equal(orphanDeletedCustomHarness.storedPayments.length, 0);

    const orphanStaticMismatchHarness = createHarness({
      findPaymentOrderByOrderId: async () => null,
      findServiceByIdentifier: async () => null,
      fetchRazorpayOrder: async () => ({
        id: 'order_orphan_static_mismatch',
        amount: 4900000, // Differs from static ₹44,000
        currency: 'INR',
        status: 'paid',
        notes: {
          itemType: 'reiki-service',
          itemId: 'reiki-training-reiki-level-1-2',
          userId: USER_A_ID,
          userEmail: 'alice@example.com',
        },
      }),
      fetchRazorpayPayment: async () => ({
        id: 'pay_orphan_static_mismatch',
        order_id: 'order_orphan_static_mismatch',
        amount: 4900000,
        currency: 'INR',
        status: 'captured',
        amount_refunded: 0,
      }),
    });
    const orphanStaticMismatchRes = await settleVerifiedRazorpayPayment(
      { orderId: 'order_orphan_static_mismatch', paymentId: 'pay_orphan_static_mismatch' },
      orphanStaticMismatchHarness.deps
    );
    assert.equal(orphanStaticMismatchRes.ok, false);
    if (!orphanStaticMismatchRes.ok) assert.equal(orphanStaticMismatchRes.status, 400);
    assert.equal(orphanStaticMismatchHarness.storedPayments.length, 0);

    // Fixed-price Yoga service settlement enforces PaymentOrder lock, category boundaries, and owner matching
    const yogaServiceId = '507f1f77bcf86cd799439301';
    const yogaOrderId = 'order_yoga_fixed_001';
    const yogaPayId = 'pay_yoga_fixed_001';
    const yogaHarness = createHarness(
      {
        fetchRazorpayOrder: async () => ({
          id: yogaOrderId,
          amount: 1000000,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: 'yoga-service',
            itemId: yogaServiceId,
            userId: USER_A_ID,
            userEmail: 'alice@example.com',
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: yogaPayId,
          order_id: yogaOrderId,
          amount: 1000000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        }),
      },
      [],
      [
        {
          orderId: yogaOrderId,
          userId: USER_A_ID,
          userEmail: 'alice@example.com',
          itemType: 'yoga-service',
          itemId: yogaServiceId,
          amountPaise: 1000000,
          amountRupees: 10000,
          currency: 'INR',
          status: 'CREATED',
        },
      ]
    );

    const wrongOwnerYogaRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: yogaOrderId,
        razorpay_payment_id: yogaPayId,
        razorpay_signature: signOrderPayment(yogaOrderId, yogaPayId),
      }),
      {
        ...yogaHarness.deps,
        getUserFromRequest: async () => makeAuthPayload(USER_B_ID),
      }
    );
    assert.equal(wrongOwnerYogaRes.status, 403);
    assert.equal(yogaHarness.storedPayments.length, 0);

    const okYogaRes = await handleVerifyRazorpayPayment(
      makeRequest({
        razorpay_order_id: yogaOrderId,
        razorpay_payment_id: yogaPayId,
        razorpay_signature: signOrderPayment(yogaOrderId, yogaPayId),
      }),
      yogaHarness.deps
    );
    assert.equal(okYogaRes.status, 200);
    assert.equal(yogaHarness.storedPayments.length, 1);
    assert.equal(yogaHarness.storedPayments[0].itemType, 'yoga-service');
    assert.equal(yogaHarness.storedPayments[0].amount, 10000);
  });
});
