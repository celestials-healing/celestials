import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import type { JWTPayload } from '../lib/auth';
import {
  handleCreateRazorpayOrder,
  type NewPaymentOrderInput,
  type OrderCourseRecord,
  type OrderProductRecord,
  type OrderUserRecord,
  type PaymentOrderRecord,
  type RazorpayOrderCreateOptions,
  type RazorpayOrderDependencies,
} from '../lib/razorpay-order';

const VALID_USER_ID = '507f1f77bcf86cd799439011';
const VALID_PRODUCT_ID = '507f1f77bcf86cd799439022';
const VALID_COURSE_ID = '507f1f77bcf86cd799439033';
const MISSING_OBJECT_ID = '507f1f77bcf86cd799439099';

function makeRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/razorpay/order', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeAuthPayload(): JWTPayload {
  return {
    userId: VALID_USER_ID,
    email: 'token-claim@example.com',
    firstName: 'Test',
    lastName: 'User',
    isVerified: true,
    sessionId: 'a'.repeat(64),
    tokenType: 'access',
  };
}

function createHarness(overrides: Partial<RazorpayOrderDependencies> = {}) {
  const gatewayCalls: RazorpayOrderCreateOptions[] = [];
  const savedOrders: PaymentOrderRecord[] = [];

  const defaultUser: OrderUserRecord = {
    _id: VALID_USER_ID,
    email: 'customer@example.com',
    firstName: 'Verified',
    lastName: 'Customer',
  };

  const deps: Partial<RazorpayOrderDependencies> = {
    getUserFromRequest: async () => makeAuthPayload(),
    connectDb: async () => undefined,
    enforceOrderRateLimit: async () => null,
    findUserById: async (id) => (id === VALID_USER_ID ? defaultUser : null),
    findProductById: async () => null,
    findCourseById: async () => null,
    getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: 'rzp_test_secret' }),
    createGatewayOrder: async (options) => {
      gatewayCalls.push(options);
      return {
        id: 'order_mock_123',
        amount: options.amount,
        currency: options.currency,
        receipt: options.receipt,
        status: 'created',
      };
    },
    savePaymentOrder: async (input: NewPaymentOrderInput) => {
      const record: PaymentOrderRecord = {
        _id: `po_${savedOrders.length + 1}`,
        ...input,
      };
      savedOrders.push(record);
      return record;
    },
    ...overrides,
  };

  return { deps, gatewayCalls, savedOrders };
}

describe('handleCreateRazorpayOrder', () => {
  it('rejects anonymous and missing-user requests with 401 without calling Razorpay', async () => {
    const anon = createHarness({ getUserFromRequest: async () => null });
    const anonRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' }),
      anon.deps
    );
    assert.equal(anonRes.status, 401);
    assert.equal(anon.gatewayCalls.length, 0);

    const deletedUser = createHarness({ findUserById: async () => null });
    const deletedRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' }),
      deletedUser.deps
    );
    assert.equal(deletedRes.status, 401);
    assert.equal(deletedUser.gatewayCalls.length, 0);
  });

  it('creates an order for a valid product using authoritative DB pricing', async () => {
    const saleProduct: OrderProductRecord = {
      _id: VALID_PRODUCT_ID,
      name: 'Amethyst Crystal',
      onSale: 'Yes',
      price: 2000,
      priceDrop: 1499.99,
    };
    const { deps, gatewayCalls, savedOrders } = createHarness({
      findProductById: async (id) => (id === VALID_PRODUCT_ID ? saleProduct : null),
    });

    const res = await handleCreateRazorpayOrder(
      makeRequest({
        itemType: 'product',
        itemId: VALID_PRODUCT_ID,
        user: { email: 'spoofed@attacker.test', name: 'Attacker' },
      }),
      deps
    );
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(gatewayCalls.length, 1);
    assert.equal(gatewayCalls[0].amount, 149999);
    assert.equal(gatewayCalls[0].notes.userId, VALID_USER_ID);
    assert.equal(gatewayCalls[0].notes.userEmail, 'customer@example.com');
    assert.equal(savedOrders.length, 1);
    assert.equal(savedOrders[0].orderId, 'order_mock_123');
    assert.equal(savedOrders[0].userId, VALID_USER_ID);
    assert.equal(savedOrders[0].userEmail, 'customer@example.com');
    assert.equal(savedOrders[0].itemType, 'product');
    assert.equal(savedOrders[0].itemId, VALID_PRODUCT_ID);
    assert.equal(savedOrders[0].amountPaise, 149999);
    assert.equal(savedOrders[0].amountRupees, 1499.99);
    assert.equal(savedOrders[0].status, 'CREATED');
    assert.equal(data.id, 'order_mock_123');
    assert.equal(data.amount, 149999);
    assert.equal(data.amountRupees, 1499.99);
    assert.equal(data.itemType, 'product');
    assert.equal(data.itemId, VALID_PRODUCT_ID);

    const regularProduct: OrderProductRecord = {
      _id: VALID_PRODUCT_ID,
      name: 'Regular Crystal',
      onSale: 'No',
      price: 1800,
      priceDrop: 0,
    };
    const regular = createHarness({
      findProductById: async () => regularProduct,
    });
    const regularRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'product', itemId: VALID_PRODUCT_ID }),
      regular.deps
    );
    const regularData = await regularRes.json();

    assert.equal(regularRes.status, 200);
    assert.equal(regular.gatewayCalls[0].amount, 180000);
    assert.equal(regularData.amount, 180000);
  });

  it('creates an order for a valid course using authoritative DB discountedPrice', async () => {
    const course: OrderCourseRecord = {
      _id: VALID_COURSE_ID,
      title: 'Chakra Healing Intensive',
      originalPrice: 12000,
      discountedPrice: 8500,
    };
    const { deps, gatewayCalls } = createHarness({
      findCourseById: async (id) => (id === VALID_COURSE_ID ? course : null),
    });

    const res = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'course', itemId: VALID_COURSE_ID }),
      deps
    );
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(gatewayCalls.length, 1);
    assert.equal(gatewayCalls[0].amount, 850000);
    assert.equal(data.amount, 850000);
    assert.equal(data.itemType, 'course');
    assert.equal(data.itemId, VALID_COURSE_ID);
  });

  it('creates orders for valid Reiki and Astrology services from the Batch 3B catalogue', async () => {
    const reiki = createHarness();
    const reikiRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' }),
      reiki.deps
    );
    const reikiData = await reikiRes.json();

    assert.equal(reikiRes.status, 200);
    assert.equal(reiki.gatewayCalls.length, 1);
    assert.equal(reiki.gatewayCalls[0].amount, 4400000);
    assert.equal(reikiData.amount, 4400000);

    const astro = createHarness();
    const astroRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'astrology-service', itemId: 'astrology-core-vedic-astrology-consultations' }),
      astro.deps
    );
    const astroData = await astroRes.json();

    assert.equal(astroRes.status, 200);
    assert.equal(astro.gatewayCalls.length, 1);
    assert.equal(astro.gatewayCalls[0].amount, 2100000);
    assert.equal(astroData.amount, 2100000);
  });

  it('rejects client-supplied amount/price/discount overrides without calling Razorpay', async () => {
    const product: OrderProductRecord = {
      _id: VALID_PRODUCT_ID,
      name: 'Crystal',
      onSale: 'No',
      price: 2500,
      priceDrop: 0,
    };
    const { deps, gatewayCalls } = createHarness({
      findProductById: async () => product,
    });

    const payloads = [
      { amount: 1 },
      { itemType: 'product', itemId: VALID_PRODUCT_ID, amount: 1 },
      { itemType: 'product', itemId: VALID_PRODUCT_ID, price: 1 },
      { itemType: 'product', itemId: VALID_PRODUCT_ID, discount: 99 },
      { itemType: 'product', itemId: VALID_PRODUCT_ID, total: 1 },
      { itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2', amount: 10 },
    ];

    for (const payload of payloads) {
      const res = await handleCreateRazorpayOrder(makeRequest(payload), deps);
      assert.equal(res.status, 400);
    }
    assert.equal(gatewayCalls.length, 0);
  });

  it('rejects invalid, unknown, mismatched, and non-purchasable items without calling Razorpay', async () => {
    const { deps, gatewayCalls } = createHarness();

    const invalidCases: Array<{ body: unknown; expectedStatus: number }> = [
      { body: '{not-json', expectedStatus: 400 },
      { body: { itemType: 'unknown', itemId: VALID_PRODUCT_ID }, expectedStatus: 400 },
      { body: { itemType: 'product', itemId: 'not-an-object-id' }, expectedStatus: 400 },
      { body: { itemType: 'course', itemId: 'not-an-object-id' }, expectedStatus: 400 },
      { body: { itemType: 'product', itemId: MISSING_OBJECT_ID }, expectedStatus: 404 },
      { body: { itemType: 'course', itemId: MISSING_OBJECT_ID }, expectedStatus: 404 },
      { body: { itemType: 'reiki-service', itemId: 'unknown-service' }, expectedStatus: 404 },
      { body: { itemType: 'reiki-service', itemId: 'astrology-core-vedic-astrology-consultations' }, expectedStatus: 400 },
      { body: { itemType: 'reiki-service', itemId: 'reiki-holistic-crystal-healing-therapy' }, expectedStatus: 400 },
    ];

    for (const testCase of invalidCases) {
      const res = await handleCreateRazorpayOrder(makeRequest(testCase.body), deps);
      assert.equal(res.status, testCase.expectedStatus);
    }
    assert.equal(gatewayCalls.length, 0);
  });

  it('rejects invalid DB product/course pricing without calling Razorpay', async () => {
    const badProduct = createHarness({
      findProductById: async () => ({
        _id: VALID_PRODUCT_ID,
        name: 'Broken Sale Product',
        onSale: 'Yes',
        price: 1500,
        priceDrop: 0,
      }),
    });
    const badProdRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'product', itemId: VALID_PRODUCT_ID }),
      badProduct.deps
    );
    assert.equal(badProdRes.status, 400);
    assert.equal(badProduct.gatewayCalls.length, 0);

    const badCourse = createHarness({
      findCourseById: async () => ({
        _id: VALID_COURSE_ID,
        title: 'Broken Course',
        originalPrice: 1000,
        discountedPrice: 1500,
      }),
    });
    const badCourseRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'course', itemId: VALID_COURSE_ID }),
      badCourse.deps
    );
    assert.equal(badCourseRes.status, 400);
    assert.equal(badCourse.gatewayCalls.length, 0);

    const missingCreds = createHarness({
      getRazorpayCredentials: () => ({ keyId: null, keySecret: null }),
    });
    const credsRes = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' }),
      missingCreds.deps
    );
    assert.equal(credsRes.status, 500);
    assert.equal(missingCreds.gatewayCalls.length, 0);
  });

  it('fails safely with 500 when local PaymentOrder persistence fails after gateway order creation', async () => {
    const persistFailure = createHarness({
      savePaymentOrder: async () => {
        throw new Error('Mongo write failed');
      },
    });
    const res = await handleCreateRazorpayOrder(
      makeRequest({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' }),
      persistFailure.deps
    );
    const data = await res.json();
    assert.equal(res.status, 500);
    assert.equal(data.id, undefined);
    assert.equal(persistFailure.savedOrders.length, 0);
  });
});
