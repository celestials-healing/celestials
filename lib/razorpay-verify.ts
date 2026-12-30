import crypto from 'crypto';
import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromToken, isAdminEmail, withAuthNoStoreHeaders, type JWTPayload } from './auth';
import { enforceCsrfProtection } from './csrf';
import { connectToDatabase } from './mongodb';
import {
  PricingValidationError,
  resolveCoursePrice,
  resolveDbServicePrice,
  resolveProductPrice,
  resolveServicePrice,
  rupeesToPaise,
} from './pricing';
import { getServiceById, ServiceCatalogError } from './service-catalog';
import type { CanonicalServiceCategoryName } from './services-shared';
import {
  dispatchPurchaseConfirmationEmail,
  getDefaultItemLabel,
  resolveStaticPurchaseItemName,
  type PurchaseConfirmationEmailInput,
} from './purchase-confirmation';
import Course from '../models/Course';
import Payment, { PAYMENT_ITEM_TYPES, type PaymentItemType } from '../models/Payment';
import PaymentOrder, { type PaymentOrderStatus } from '../models/PaymentOrder';
import Product from '../models/Product';
import Service from '../models/Service';
import User from '../models/User';
import {
  enforceRateLimits,
  getTrustedClientIp,
  isTrustedIpIdentifier,
  RATE_LIMIT_POLICIES,
} from './rate-limit';
import {
  DEFAULT_MAX_JSON_BODY_BYTES,
  parseJsonObjectBody,
  sanitizeErrorForLog,
} from './validation';

export interface VerifyUserRecord {
  _id: { toString(): string } | string;
  email: string;
  firstName?: string;
  lastName?: string;
  isVerified?: boolean;
  requiresEmailVerification?: boolean;
}

export interface VerifyProductRecord {
  _id: { toString(): string } | string;
  name?: string;
  onSale?: unknown;
  price?: unknown;
  priceDrop?: unknown;
}

export interface VerifyCourseRecord {
  _id: { toString(): string } | string;
  title?: string;
  originalPrice?: unknown;
  discountedPrice?: unknown;
}

export interface VerifyServiceRecord {
  _id: { toString(): string } | string;
  catalogId?: string | null;
  title?: string;
  category?: CanonicalServiceCategoryName | string;
  pricingMode?: unknown;
  price?: unknown;
  isActive?: boolean;
}

const SERVICE_CATALOG_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,127}$/i;

export interface RazorpayFetchedOrder {
  id: string;
  amount: number | string;
  currency?: string;
  status?: string;
  notes?: Record<string, unknown> | null;
}

export interface RazorpayFetchedPayment {
  id: string;
  order_id: string | null;
  amount: number | string;
  currency?: string;
  status?: string;
  amount_refunded?: number;
}

export interface PaymentRecordData {
  _id?: unknown;
  orderId: string;
  paymentId: string;
  amount: number;
  userId?: { toString(): string } | string | null;
  userEmail: string;
  userName: string;
  itemType?: PaymentItemType;
  itemId?: string;
  status: string;
  createdAt?: Date | string;
}

export interface PaymentOrderRecordData {
  _id?: unknown;
  orderId: string;
  userId: { toString(): string } | string;
  userEmail: string;
  itemType: PaymentItemType;
  itemId: string;
  amountPaise: number;
  amountRupees: number;
  currency: string;
  status: PaymentOrderStatus;
  paymentId?: string | null;
  reconciledAt?: Date | string | null;
  lastReconciledAt?: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface NewPaymentInput {
  orderId: string;
  paymentId: string;
  amount: number;
  userId: string;
  userEmail: string;
  userName: string;
  itemType: PaymentItemType;
  itemId: string;
  status: 'SUCCESS';
}

export interface SettlementUserContext {
  id: string;
  email: string;
  name?: string;
  isVerified?: boolean;
  requiresEmailVerification?: boolean;
}

export interface SettleRazorpayPaymentInput {
  orderId: string;
  paymentId: string;
  authenticatedUser?: SettlementUserContext;
  reconciledAt?: Date;
}

export type SettleRazorpayPaymentResult =
  | {
      ok: true;
      status: 200;
      payment: PaymentRecordData;
      paymentOrder: PaymentOrderRecordData | null;
      alreadySettled: boolean;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 500 | 502;
      message: string;
    };

export interface RazorpayVerifyDependencies {
  checkCsrf?: (req: NextRequest) => NextResponse | null;
  enforceVerifyRateLimit?: (req: NextRequest, userId: string) => Promise<NextResponse | null>;
  getUserFromRequest: (req: NextRequest) => Promise<JWTPayload | null>;
  connectDb: () => Promise<unknown>;
  findUserById: (id: string) => Promise<VerifyUserRecord | null>;
  findProductById: (id: string) => Promise<VerifyProductRecord | null>;
  findCourseById: (id: string) => Promise<VerifyCourseRecord | null>;
  findServiceByIdentifier?: (identifier: string) => Promise<VerifyServiceRecord | null>;
  getRazorpayCredentials: () => { keyId: string | null; keySecret: string | null };
  fetchRazorpayOrder: (
    orderId: string,
    credentials: { keyId: string; keySecret: string }
  ) => Promise<RazorpayFetchedOrder>;
  fetchRazorpayPayment: (
    paymentId: string,
    credentials: { keyId: string; keySecret: string }
  ) => Promise<RazorpayFetchedPayment>;
  findPaymentByPaymentId: (paymentId: string) => Promise<PaymentRecordData | null>;
  findPaymentByOrderId: (orderId: string) => Promise<PaymentRecordData | null>;
  saveVerifiedPayment: (input: NewPaymentInput) => Promise<PaymentRecordData>;
  findPaymentOrderByOrderId: (orderId: string) => Promise<PaymentOrderRecordData | null>;
  markPaymentOrderPaid: (input: {
    orderId: string;
    paymentId: string;
    reconciledAt?: Date;
  }) => Promise<PaymentOrderRecordData | null>;
  sendPurchaseConfirmationEmail?: (
    input: PurchaseConfirmationEmailInput
  ) => Promise<boolean>;
  markConfirmationEmailSent?: (paymentId: string, sentAt: Date) => Promise<void>;
}

const defaultVerifyCsrfCheck = (req: NextRequest): NextResponse | null =>
  enforceCsrfProtection(req);

const defaultDependencies: RazorpayVerifyDependencies = {
  checkCsrf: defaultVerifyCsrfCheck,
  enforceVerifyRateLimit: (req, userId) => {
    const clientIp = getTrustedClientIp(req);
    const policies: Array<{ namespace: string; key: string; max: number; windowMs: number }> = [
      { ...RATE_LIMIT_POLICIES.RAZORPAY_VERIFY_USER, key: userId },
    ];
    if (isTrustedIpIdentifier(clientIp)) {
      policies.push({ ...RATE_LIMIT_POLICIES.RAZORPAY_VERIFY_IP, key: clientIp });
    }
    return enforceRateLimits(policies);
  },
  getUserFromRequest: (req) => getUserFromToken(req),
  connectDb: () => connectToDatabase(),
  findUserById: (id) =>
    User.findById(id)
      .select('_id email firstName lastName isVerified requiresEmailVerification')
      .lean<VerifyUserRecord | null>(),
  findProductById: (id) =>
    Product.findById(id)
      .select('_id name onSale price priceDrop')
      .lean<VerifyProductRecord | null>(),
  findCourseById: (id) =>
    Course.findById(id)
      .select('_id title originalPrice discountedPrice')
      .lean<VerifyCourseRecord | null>(),
  findServiceByIdentifier: async (identifier) => {
    const trimmed = identifier.trim();
    if (!trimmed || mongoose.connection.readyState === 0) return null;

    if (mongoose.Types.ObjectId.isValid(trimmed)) {
      const byObjectId = await Service.findById(trimmed)
        .select('_id catalogId title category pricingMode price isActive')
        .lean<VerifyServiceRecord | null>();
      if (byObjectId) {
        return byObjectId;
      }
    }

    if (!SERVICE_CATALOG_ID_REGEX.test(trimmed)) {
      return null;
    }

    return Service.findOne({ catalogId: trimmed })
      .select('_id catalogId title category pricingMode price isActive')
      .lean<VerifyServiceRecord | null>();
  },
  getRazorpayCredentials: () => ({
    keyId: process.env.RAZORPAY_KEY_ID?.trim() || null,
    keySecret: process.env.RAZORPAY_KEY_SECRET?.trim() || null,
  }),
  fetchRazorpayOrder: async (orderId, credentials) => {
    const instance = new Razorpay({
      key_id: credentials.keyId,
      key_secret: credentials.keySecret,
    });
    const order = await instance.orders.fetch(orderId);
    return order as unknown as RazorpayFetchedOrder;
  },
  fetchRazorpayPayment: async (paymentId, credentials) => {
    const instance = new Razorpay({
      key_id: credentials.keyId,
      key_secret: credentials.keySecret,
    });
    const payment = await instance.payments.fetch(paymentId);
    return payment as unknown as RazorpayFetchedPayment;
  },
  findPaymentByPaymentId: (paymentId) =>
    Payment.findOne({ paymentId }).select('-__v').lean<PaymentRecordData | null>(),
  findPaymentByOrderId: (orderId) =>
    Payment.findOne({ orderId, status: 'SUCCESS' })
      .select('-__v')
      .lean<PaymentRecordData | null>(),
  saveVerifiedPayment: async (input) => {
    const created = await Payment.create(input);
    const plain = created.toObject() as PaymentRecordData & { __v?: unknown };
    delete plain.__v;
    return plain;
  },
  findPaymentOrderByOrderId: (orderId) =>
    PaymentOrder.findOne({ orderId }).select('-__v').lean<PaymentOrderRecordData | null>(),
  markPaymentOrderPaid: async ({ orderId, paymentId, reconciledAt }) => {
    const updateFields: Record<string, unknown> = {
      status: 'PAID',
      paymentId,
    };
    if (reconciledAt) {
      updateFields.reconciledAt = reconciledAt;
      updateFields.lastReconciledAt = reconciledAt;
    }

    return PaymentOrder.findOneAndUpdate(
      {
        orderId,
        $or: [{ status: { $ne: 'PAID' } }, { paymentId }],
      },
      { $set: updateFields },
      { returnDocument: 'after' }
    )
      .select('-__v')
      .lean<PaymentOrderRecordData | null>();
  },
  sendPurchaseConfirmationEmail: (input) => dispatchPurchaseConfirmationEmail(input),
  markConfirmationEmailSent: async (paymentId, sentAt) => {
    await Payment.updateOne(
      { paymentId, confirmationEmailSentAt: { $exists: false } },
      { $set: { confirmationEmailSentAt: sentAt } }
    );
  },
};

// Serialize in-process verification/settlement per paymentId & orderId;
// cross-process uniqueness is enforced by MongoDB unique indexes on Payment & PaymentOrder.
const inFlightVerifyLocks = new Map<string, Promise<unknown>>();

async function withVerifyLocks<T>(keys: string[], task: () => Promise<T>): Promise<T> {
  const uniqueSortedKeys = [...new Set(keys)].sort();

  const acquireNext = async (index: number): Promise<T> => {
    if (index >= uniqueSortedKeys.length) {
      return task();
    }

    const key = uniqueSortedKeys[index];
    const previous = inFlightVerifyLocks.get(key) ?? Promise.resolve();

    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(
      () => current,
      () => current
    );
    inFlightVerifyLocks.set(key, chained);

    try {
      await previous;
      return await acquireNext(index + 1);
    } finally {
      release();
      if (inFlightVerifyLocks.get(key) === chained) {
        inFlightVerifyLocks.delete(key);
      }
    }
  };

  return acquireNext(0);
}

function isValidIdentifier(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 128 && !/\s/.test(trimmed);
}

function isValidVerifyItemType(value: unknown): value is PaymentItemType {
  return (
    typeof value === 'string' &&
    (PAYMENT_ITEM_TYPES as readonly string[]).includes(value)
  );
}

function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret: string
): boolean {
  const normalizedSignature = signature.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedSignature)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(normalizedSignature, 'hex');

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

function isMatchingExistingRecord(
  existing: PaymentRecordData,
  expected: {
    paymentId: string;
    orderId: string;
    userId: string;
    userEmail: string;
    expectedAmountPaise: number;
    itemType: PaymentItemType;
    itemId: string;
  }
): boolean {
  if (
    existing.paymentId !== expected.paymentId ||
    existing.orderId !== expected.orderId ||
    typeof existing.userEmail !== 'string' ||
    existing.userEmail.trim().toLowerCase() !== expected.userEmail.trim().toLowerCase() ||
    existing.status !== 'SUCCESS' ||
    typeof existing.amount !== 'number' ||
    !Number.isFinite(existing.amount) ||
    Math.round(existing.amount * 100) !== expected.expectedAmountPaise
  ) {
    return false;
  }

  if (existing.userId != null) {
    const existingUserId =
      typeof existing.userId === 'string'
        ? existing.userId
        : existing.userId.toString();
    if (existingUserId !== expected.userId) {
      return false;
    }
  }

  if (existing.itemType != null && existing.itemType !== expected.itemType) {
    return false;
  }

  if (existing.itemId != null && existing.itemId !== expected.itemId) {
    return false;
  }

  return true;
}

async function resolveExpectedItem(
  itemType: unknown,
  itemId: unknown,
  deps: RazorpayVerifyDependencies
): Promise<{ amountPaise: number; itemType: PaymentItemType; itemId: string }> {
  if (!isValidVerifyItemType(itemType) || typeof itemId !== 'string' || !itemId.trim()) {
    throw new PricingValidationError(
      'INVALID_AMOUNT',
      'Order item metadata is missing or invalid'
    );
  }

  const normalizedItemId = itemId.trim();

  if (itemType === 'product') {
    if (!mongoose.Types.ObjectId.isValid(normalizedItemId)) {
      throw new PricingValidationError('INVALID_PRODUCT_PRICING', 'Invalid product ID on order');
    }
    const product = await deps.findProductById(normalizedItemId);
    if (!product) {
      throw new PricingValidationError('INVALID_PRODUCT_PRICING', 'Ordered product no longer exists');
    }
    const resolved = resolveProductPrice(product);
    return {
      amountPaise: rupeesToPaise(resolved.amountRupees, 'Product amount'),
      itemType,
      itemId: String(product._id),
    };
  }

  if (itemType === 'course') {
    if (!mongoose.Types.ObjectId.isValid(normalizedItemId)) {
      throw new PricingValidationError('INVALID_COURSE_PRICING', 'Invalid course ID on order');
    }
    const course = await deps.findCourseById(normalizedItemId);
    if (!course) {
      throw new PricingValidationError('INVALID_COURSE_PRICING', 'Ordered course no longer exists');
    }
    const resolved = resolveCoursePrice(course);
    return {
      amountPaise: rupeesToPaise(resolved.amountRupees, 'Course amount'),
      itemType,
      itemId: String(course._id),
    };
  }

  const serviceCategoryMap = {
    'reiki-service': { category: 'Reiki', domain: 'reiki' },
    'astrology-service': { category: 'Astrology', domain: 'astrology' },
    'yoga-service': { category: 'Yoga', domain: 'yoga' },
  } as const;
  const { category: expectedCategory, domain: expectedDomain } = serviceCategoryMap[itemType];
  const lookupService = deps.findServiceByIdentifier ?? defaultDependencies.findServiceByIdentifier;
  const dbService = lookupService ? await lookupService(normalizedItemId) : null;

  if (dbService) {
    const resolved = resolveDbServicePrice(dbService, {
      expectedCategory,
      requireActive: false,
    });
    return {
      amountPaise: resolved.amountPaise,
      itemType,
      itemId: resolved.serviceId,
    };
  }

  // Fallback for legacy static-catalogue orders if the service was removed from MongoDB.
  const service = getServiceById(normalizedItemId);
  if (service.domain !== expectedDomain) {
    throw new PricingValidationError(
      'INVALID_AMOUNT',
      'Order service metadata does not match itemType'
    );
  }
  const resolved = resolveServicePrice(service.id);
  return {
    amountPaise: rupeesToPaise(resolved.amountRupees, 'Service amount'),
    itemType,
    itemId: resolved.serviceId,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const errObj = error as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === 11000 || errObj.cause?.code === 11000;
}

async function syncPaymentOrderPaid(
  storedOrder: PaymentOrderRecordData | null,
  orderId: string,
  paymentId: string,
  reconciledAt: Date | undefined,
  deps: RazorpayVerifyDependencies
): Promise<{ ok: true; order: PaymentOrderRecordData | null } | { ok: false; message: string }> {
  if (!storedOrder) {
    return { ok: true, order: null };
  }

  if (
    storedOrder.status === 'PAID' &&
    storedOrder.paymentId &&
    storedOrder.paymentId !== paymentId
  ) {
    return {
      ok: false,
      message: 'Order has already been paid with another payment',
    };
  }

  if (storedOrder.status === 'PAID' && storedOrder.paymentId === paymentId) {
    return { ok: true, order: storedOrder };
  }

  const updated = await deps.markPaymentOrderPaid({
    orderId,
    paymentId,
    reconciledAt,
  });

  if (
    updated &&
    updated.status === 'PAID' &&
    updated.paymentId &&
    updated.paymentId !== paymentId
  ) {
    return {
      ok: false,
      message: 'Order has already been paid with another payment',
    };
  }

  return { ok: true, order: updated ?? storedOrder };
}

/**
 * Shared idempotent settlement helper usable by browser verification,
 * Razorpay webhooks, and payment reconciliation without requiring browser cookies.
 *
 * Note: Payment creation and PaymentOrder update are sequential operations designed
 * for safe retry recovery rather than a multi-document transaction. If Payment is
 * persisted and updating PaymentOrder fails, retrying settlement repairs PaymentOrder
 * without creating duplicate Payment records.
 */
export async function settleVerifiedRazorpayPayment(
  input: SettleRazorpayPaymentInput,
  overrides: Partial<RazorpayVerifyDependencies> = {}
): Promise<SettleRazorpayPaymentResult> {
  const deps: RazorpayVerifyDependencies = { ...defaultDependencies, ...overrides };

  if (!isValidIdentifier(input.orderId) || !isValidIdentifier(input.paymentId)) {
    return {
      ok: false,
      status: 400,
      message: 'Missing or invalid Razorpay payment identifiers',
    };
  }

  const orderId = input.orderId.trim();
  const paymentId = input.paymentId.trim();

  const { keyId, keySecret } = deps.getRazorpayCredentials();
  if (!keyId || !keySecret) {
    console.error(
      'Razorpay payment settlement failed: missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET'
    );
    return {
      ok: false,
      status: 500,
      message: 'Payment gateway configuration error',
    };
  }

  await deps.connectDb();

  return withVerifyLocks([`payment:${paymentId}`, `order:${orderId}`], async () => {
    let razorpayOrder: RazorpayFetchedOrder;
    let razorpayPayment: RazorpayFetchedPayment;

    try {
      [razorpayOrder, razorpayPayment] = await Promise.all([
        deps.fetchRazorpayOrder(orderId, { keyId, keySecret }),
        deps.fetchRazorpayPayment(paymentId, { keyId, keySecret }),
      ]);
    } catch (gatewayError) {
      console.error(
        'Razorpay gateway fetch error:',
        sanitizeErrorForLog(gatewayError, { omitMessage: true })
      );
      return {
        ok: false,
        status: 502,
        message: 'Unable to verify payment with payment gateway',
      };
    }

    if (
      !razorpayOrder ||
      !razorpayPayment ||
      razorpayOrder.id !== orderId ||
      razorpayPayment.id !== paymentId
    ) {
      return {
        ok: false,
        status: 400,
        message: 'Invalid payment gateway response',
      };
    }

    if (razorpayPayment.order_id !== orderId) {
      return {
        ok: false,
        status: 400,
        message: 'Payment does not belong to the specified order',
      };
    }

    const storedOrder = await deps.findPaymentOrderByOrderId(orderId);

    const orderNotes =
      razorpayOrder.notes &&
      typeof razorpayOrder.notes === 'object' &&
      !Array.isArray(razorpayOrder.notes)
        ? razorpayOrder.notes
        : null;

    const notesUserId =
      typeof orderNotes?.userId === 'string' ? orderNotes.userId.trim() : '';
    const notesUserEmail =
      typeof orderNotes?.userEmail === 'string'
        ? orderNotes.userEmail.trim().toLowerCase()
        : '';
    const notesItemType =
      typeof orderNotes?.itemType === 'string' ? orderNotes.itemType.trim() : '';
    const notesItemId =
      typeof orderNotes?.itemId === 'string' ? orderNotes.itemId.trim() : '';

    if (storedOrder) {
      if (storedOrder.orderId !== orderId) {
        return {
          ok: false,
          status: 400,
          message: 'Order ID conflicts with recorded order',
        };
      }

      if (
        !isValidVerifyItemType(storedOrder.itemType) ||
        typeof storedOrder.itemId !== 'string' ||
        !storedOrder.itemId.trim() ||
        !Number.isSafeInteger(storedOrder.amountPaise) ||
        storedOrder.amountPaise <= 0 ||
        storedOrder.currency !== 'INR'
      ) {
        return {
          ok: false,
          status: 400,
          message: 'Stored order record contains invalid pricing or item metadata',
        };
      }

      const storedUserId = String(storedOrder.userId);
      if (notesUserId && notesUserId !== storedUserId) {
        return {
          ok: false,
          status: 403,
          message: 'Order user metadata conflicts with recorded order',
        };
      }

      if (
        notesUserEmail &&
        notesUserEmail !== storedOrder.userEmail.trim().toLowerCase()
      ) {
        return {
          ok: false,
          status: 403,
          message: 'Order email metadata conflicts with recorded order',
        };
      }

      if (
        (notesItemType && notesItemType !== storedOrder.itemType) ||
        (notesItemId && notesItemId !== storedOrder.itemId.trim())
      ) {
        return {
          ok: false,
          status: 400,
          message: 'Order item metadata conflicts with recorded order',
        };
      }

      if (
        storedOrder.amountPaise !== Number(razorpayOrder.amount) ||
        (razorpayOrder.currency && storedOrder.currency !== razorpayOrder.currency)
      ) {
        return {
          ok: false,
          status: 400,
          message: 'Order amount or currency conflicts with recorded order',
        };
      }

      if (
        storedOrder.status === 'PAID' &&
        storedOrder.paymentId &&
        storedOrder.paymentId !== paymentId
      ) {
        return {
          ok: false,
          status: 409,
          message: 'Order has already been paid with another payment',
        };
      }
    }

    const effectiveOwnerId = storedOrder ? String(storedOrder.userId) : notesUserId;
    if (!effectiveOwnerId || !mongoose.Types.ObjectId.isValid(effectiveOwnerId)) {
      return {
        ok: false,
        status: 403,
        message: 'Order does not belong to a valid user',
      };
    }

    let ownerUserId = effectiveOwnerId;
    let ownerUserEmail = '';
    let ownerUserName = '';
    let ownerIsVerified: boolean | undefined;
    let ownerRequiresEmailVerification: boolean | undefined;

    if (input.authenticatedUser) {
      if (
        effectiveOwnerId !== input.authenticatedUser.id ||
        (notesUserId && notesUserId !== input.authenticatedUser.id)
      ) {
        return {
          ok: false,
          status: 403,
          message: 'Order does not belong to the authenticated user',
        };
      }

      const normalizedAuthEmail = input.authenticatedUser.email.trim().toLowerCase();
      if (
        (notesUserEmail && notesUserEmail !== normalizedAuthEmail) ||
        (storedOrder && storedOrder.userEmail.trim().toLowerCase() !== normalizedAuthEmail)
      ) {
        return {
          ok: false,
          status: 403,
          message: 'Order does not belong to the authenticated user',
        };
      }

      ownerUserId = input.authenticatedUser.id;
      ownerUserEmail = input.authenticatedUser.email.trim();
      ownerUserName = input.authenticatedUser.name?.trim() || ownerUserEmail;
      ownerIsVerified = input.authenticatedUser.isVerified;
      ownerRequiresEmailVerification = input.authenticatedUser.requiresEmailVerification;
    } else {
      const dbOwner = await deps.findUserById(effectiveOwnerId);
      if (!dbOwner || !dbOwner.email) {
        return {
          ok: false,
          status: 403,
          message: 'Order owner account could not be verified',
        };
      }

      const normalizedDbEmail = dbOwner.email.trim().toLowerCase();
      if (
        (notesUserEmail && notesUserEmail !== normalizedDbEmail) ||
        (storedOrder && storedOrder.userEmail.trim().toLowerCase() !== normalizedDbEmail)
      ) {
        return {
          ok: false,
          status: 403,
          message: 'Order email metadata conflicts with account record',
        };
      }

      ownerUserId =
        typeof dbOwner._id === 'string' ? dbOwner._id : dbOwner._id.toString();
      ownerUserEmail = dbOwner.email.trim();
      ownerUserName =
        [dbOwner.firstName, dbOwner.lastName].filter(Boolean).join(' ').trim() ||
        ownerUserEmail;
      ownerIsVerified = dbOwner.isVerified;
      ownerRequiresEmailVerification = dbOwner.requiresEmailVerification;
    }

    if (razorpayPayment.status !== 'captured') {
      return {
        ok: false,
        status: 400,
        message: 'Payment has not been captured',
      };
    }

    if (
      typeof razorpayPayment.amount_refunded === 'number' &&
      razorpayPayment.amount_refunded > 0
    ) {
      return {
        ok: false,
        status: 400,
        message: 'Refunded payment cannot be verified',
      };
    }

    if (razorpayOrder.currency !== 'INR' || razorpayPayment.currency !== 'INR') {
      return {
        ok: false,
        status: 400,
        message: 'Invalid payment currency',
      };
    }

    const orderAmountPaise = Number(razorpayOrder.amount);
    const paymentAmountPaise = Number(razorpayPayment.amount);

    if (
      !Number.isSafeInteger(orderAmountPaise) ||
      orderAmountPaise <= 0 ||
      !Number.isSafeInteger(paymentAmountPaise) ||
      paymentAmountPaise <= 0
    ) {
      return {
        ok: false,
        status: 400,
        message: 'Invalid gateway payment amount',
      };
    }

    if (orderAmountPaise !== paymentAmountPaise) {
      return {
        ok: false,
        status: 400,
        message: 'Payment amount does not match order amount',
      };
    }

    let expectedItem: {
      amountPaise: number;
      itemType: PaymentItemType;
      itemId: string;
    };

    if (storedOrder) {
      // Batch 3I: Treat the locally persisted PaymentOrder as the authoritative locked price
      // agreed when the order was created, so later catalogue price edits do not break settlement.
      expectedItem = {
        amountPaise: storedOrder.amountPaise,
        itemType: storedOrder.itemType,
        itemId: storedOrder.itemId.trim(),
      };
    } else {
      // When no local PaymentOrder exists (e.g. historical or orphaned Razorpay order),
      // independently validate authoritative item price from DB/catalogue rather than trusting notes.
      try {
        expectedItem = await resolveExpectedItem(
          orderNotes?.itemType,
          orderNotes?.itemId,
          deps
        );
      } catch (pricingError) {
        if (
          pricingError instanceof PricingValidationError ||
          pricingError instanceof ServiceCatalogError
        ) {
          return {
            ok: false,
            status: 400,
            message: pricingError.message,
          };
        }
        throw pricingError;
      }
    }

    if (orderAmountPaise !== expectedItem.amountPaise || paymentAmountPaise !== expectedItem.amountPaise) {
      return {
        ok: false,
        status: 400,
        message: 'Order amount does not match authoritative item price',
      };
    }

    const expectedMatch = {
      paymentId,
      orderId,
      userId: ownerUserId,
      userEmail: ownerUserEmail,
      expectedAmountPaise: paymentAmountPaise,
      itemType: expectedItem.itemType,
      itemId: expectedItem.itemId,
    };

    const existingByPayment = await deps.findPaymentByPaymentId(paymentId);
    if (existingByPayment) {
      if (!isMatchingExistingRecord(existingByPayment, expectedMatch)) {
        return {
          ok: false,
          status: 409,
          message: 'Payment ID has already been used for another transaction',
        };
      }

      const syncResult = await syncPaymentOrderPaid(
        storedOrder,
        orderId,
        paymentId,
        input.reconciledAt,
        deps
      );
      if (!syncResult.ok) {
        return {
          ok: false,
          status: 409,
          message: syncResult.message,
        };
      }

      return {
        ok: true,
        status: 200,
        payment: existingByPayment,
        paymentOrder: syncResult.order,
        alreadySettled: true,
      };
    }

    const existingByOrder = await deps.findPaymentByOrderId(orderId);
    if (existingByOrder && existingByOrder.paymentId !== paymentId) {
      return {
        ok: false,
        status: 409,
        message: 'Order has already been paid with another payment',
      };
    }

    const newPayment: NewPaymentInput = {
      orderId,
      paymentId,
      amount: paymentAmountPaise / 100,
      userId: ownerUserId,
      userEmail: ownerUserEmail,
      userName: ownerUserName,
      itemType: expectedItem.itemType,
      itemId: expectedItem.itemId,
      status: 'SUCCESS',
    };

    let savedPayment: PaymentRecordData;
    try {
      savedPayment = await deps.saveVerifiedPayment(newPayment);
      if (!isMatchingExistingRecord(savedPayment, expectedMatch)) {
        return {
          ok: false,
          status: 409,
          message: 'Payment record conflict',
        };
      }
    } catch (saveError) {
      if (isDuplicateKeyError(saveError)) {
        const existingAfterConflict = await deps.findPaymentByPaymentId(paymentId);
        if (existingAfterConflict) {
          if (isMatchingExistingRecord(existingAfterConflict, expectedMatch)) {
            const syncResult = await syncPaymentOrderPaid(
              storedOrder,
              orderId,
              paymentId,
              input.reconciledAt,
              deps
            );
            if (!syncResult.ok) {
              return {
                ok: false,
                status: 409,
                message: syncResult.message,
              };
            }

            return {
              ok: true,
              status: 200,
              payment: existingAfterConflict,
              paymentOrder: syncResult.order,
              alreadySettled: true,
            };
          }

          return {
            ok: false,
            status: 409,
            message: 'Payment ID has already been used for another transaction',
          };
        }

        const existingOrderAfterConflict = await deps.findPaymentByOrderId(orderId);
        if (existingOrderAfterConflict && existingOrderAfterConflict.paymentId !== paymentId) {
          return {
            ok: false,
            status: 409,
            message: 'Order has already been paid with another payment',
          };
        }

        return {
          ok: false,
          status: 409,
          message: 'Duplicate payment conflict',
        };
      }
      throw saveError;
    }

    const syncResult = await syncPaymentOrderPaid(
      storedOrder,
      orderId,
      paymentId,
      input.reconciledAt,
      deps
    );
    if (!syncResult.ok) {
      return {
        ok: false,
        status: 409,
        message: syncResult.message,
      };
    }

    const isBlockedPendingVerification =
      ownerRequiresEmailVerification === true &&
      ownerIsVerified !== true &&
      !isAdminEmail(ownerUserEmail);

    if (!isBlockedPendingVerification) {
      const sendConfirmation =
        deps.sendPurchaseConfirmationEmail ?? defaultDependencies.sendPurchaseConfirmationEmail;
      if (sendConfirmation) {
        let resolvedItemName: string | undefined;
        try {
          if (
            expectedItem.itemType === 'reiki-service' ||
            expectedItem.itemType === 'astrology-service' ||
            expectedItem.itemType === 'yoga-service'
          ) {
            const lookupService =
              deps.findServiceByIdentifier ?? defaultDependencies.findServiceByIdentifier;
            const service = lookupService ? await lookupService(expectedItem.itemId) : null;
            if (typeof service?.title === 'string' && service.title.trim()) {
              resolvedItemName = service.title.trim();
            }
          } else if (expectedItem.itemType === 'product') {
            const prod = await deps.findProductById(expectedItem.itemId);
            if (typeof prod?.name === 'string' && prod.name.trim()) {
              resolvedItemName = prod.name.trim();
            }
          } else if (expectedItem.itemType === 'course') {
            const course = await deps.findCourseById(expectedItem.itemId);
            if (typeof course?.title === 'string' && course.title.trim()) {
              resolvedItemName = course.title.trim();
            }
          }
        } catch {
          // Fall back to static/category label if optional item title lookup fails
        }

        if (!resolvedItemName) {
          resolvedItemName = resolveStaticPurchaseItemName(
            expectedItem.itemType,
            expectedItem.itemId
          );
        }

        const emailSent = await sendConfirmation({
          recipientEmail: ownerUserEmail,
          recipientName: ownerUserName,
          orderId,
          paymentId,
          itemName: resolvedItemName ?? getDefaultItemLabel(expectedItem.itemType),
          itemType: expectedItem.itemType,
          amountRupees: savedPayment.amount,
        });

        if (emailSent) {
          const markSent =
            overrides.markConfirmationEmailSent ??
            (!overrides.saveVerifiedPayment
              ? defaultDependencies.markConfirmationEmailSent
              : undefined);
          if (markSent) {
            await markSent(paymentId, new Date()).catch((markErr: unknown) => {
              console.error(
                'Failed to record confirmationEmailSentAt:',
                sanitizeErrorForLog(markErr, { omitMessage: true })
              );
            });
          }
        }
      }
    }

    return {
      ok: true,
      status: 200,
      payment: savedPayment,
      paymentOrder: syncResult.order,
      alreadySettled: false,
    };
  });
}

/**
 * Browser verification handler: authenticates caller via server-side session,
 * verifies Razorpay HMAC signature in constant time, and delegates settlement
 * to the shared settleVerifiedRazorpayPayment helper.
 */
export async function handleVerifyRazorpayPayment(
  req: NextRequest,
  overrides: Partial<RazorpayVerifyDependencies> = {}
): Promise<NextResponse> {
  return withAuthNoStoreHeaders(await handleVerifyRazorpayPaymentInner(req, overrides));
}

async function handleVerifyRazorpayPaymentInner(
  req: NextRequest,
  overrides: Partial<RazorpayVerifyDependencies> = {}
): Promise<NextResponse> {
  const deps: RazorpayVerifyDependencies = { ...defaultDependencies, ...overrides };

  try {
    const csrfError = (deps.checkCsrf ?? defaultVerifyCsrfCheck)(req);
    if (csrfError) {
      return csrfError;
    }

    const tokenPayload = await deps.getUserFromRequest(req);
    if (
      !tokenPayload ||
      !tokenPayload.userId ||
      !mongoose.Types.ObjectId.isValid(tokenPayload.userId)
    ) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' },
        { status: 401 }
      );
    }

    const rateLimited = await (
      deps.enforceVerifyRateLimit ?? defaultDependencies.enforceVerifyRateLimit!
    )(req, tokenPayload.userId);
    if (rateLimited) {
      return rateLimited;
    }

    await deps.connectDb();

    const dbUser = await deps.findUserById(tokenPayload.userId);
    if (!dbUser || !dbUser.email) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' },
        { status: 401 }
      );
    }

    const authUserId =
      typeof dbUser._id === 'string' ? dbUser._id : dbUser._id.toString();
    const authUserEmail = dbUser.email.trim();
    const authUserName =
      [dbUser.firstName, dbUser.lastName].filter(Boolean).join(' ').trim() ||
      authUserEmail;

    const parsedBody = await parseJsonObjectBody(req, {
      maxBytes: DEFAULT_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const body = parsedBody.data;
    if (
      !isValidIdentifier(body.razorpay_order_id) ||
      !isValidIdentifier(body.razorpay_payment_id) ||
      typeof body.razorpay_signature !== 'string' ||
      !body.razorpay_signature.trim()
    ) {
      return NextResponse.json(
        { success: false, message: 'Missing or invalid Razorpay verification parameters' },
        { status: 400 }
      );
    }

    const orderId = body.razorpay_order_id.trim();
    const paymentId = body.razorpay_payment_id.trim();
    const signature = body.razorpay_signature.trim();

    const { keyId, keySecret } = deps.getRazorpayCredentials();
    if (!keyId || !keySecret) {
      console.error(
        'Razorpay payment verification failed: missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET'
      );
      return NextResponse.json(
        { success: false, message: 'Payment gateway configuration error' },
        { status: 500 }
      );
    }

    if (!verifyRazorpaySignature(orderId, paymentId, signature, keySecret)) {
      return NextResponse.json(
        { success: false, message: 'Invalid signature' },
        { status: 400 }
      );
    }

    const settlement = await settleVerifiedRazorpayPayment(
      {
        orderId,
        paymentId,
        authenticatedUser: {
          id: authUserId,
          email: authUserEmail,
          name: authUserName,
          isVerified: dbUser.isVerified,
          requiresEmailVerification: dbUser.requiresEmailVerification,
        },
      },
      deps
    );

    if (!settlement.ok) {
      return NextResponse.json(
        { success: false, message: settlement.message },
        { status: settlement.status }
      );
    }

    return NextResponse.json({
      success: true,
      payment: settlement.payment,
    });
  } catch (error) {
    console.error('Verify API Error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json(
      { success: false, message: 'Server error' },
      { status: 500 }
    );
  }
}
