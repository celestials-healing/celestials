import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromToken, withAuthNoStoreHeaders, type JWTPayload } from './auth';
import { enforceCsrfProtection } from './csrf';
import { connectToDatabase } from './mongodb';
import {
  PricingValidationError,
  resolveCoursePrice,
  resolveDbServicePrice,
  resolveProductPrice,
  rupeesToPaise,
} from './pricing';
import type { CanonicalServiceCategoryName } from './services-shared';
import Course from '../models/Course';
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

export const VALID_ORDER_ITEM_TYPES = [
  'product',
  'course',
  'reiki-service',
  'astrology-service',
  'yoga-service',
] as const;

const SERVICE_ITEM_TYPE_TO_CATEGORY = {
  'reiki-service': 'Reiki',
  'astrology-service': 'Astrology',
  'yoga-service': 'Yoga',
} as const;

export type OrderItemType = (typeof VALID_ORDER_ITEM_TYPES)[number];

const FORBIDDEN_CLIENT_PRICING_FIELDS = [
  'amount',
  'price',
  'priceDrop',
  'originalPrice',
  'discountedPrice',
  'discount',
  'total',
] as const;

export interface OrderUserRecord {
  _id: { toString(): string } | string;
  email: string;
  firstName?: string;
  lastName?: string;
}

export interface OrderProductRecord {
  _id: { toString(): string } | string;
  name?: string;
  onSale?: unknown;
  price?: unknown;
  priceDrop?: unknown;
  isArchived?: boolean;
}

export interface OrderCourseRecord {
  _id: { toString(): string } | string;
  title?: string;
  originalPrice?: unknown;
  discountedPrice?: unknown;
  isArchived?: boolean;
}

export interface OrderServiceRecord {
  _id: { toString(): string } | string;
  catalogId?: string | null;
  title?: string;
  category?: CanonicalServiceCategoryName | string;
  pricingMode?: unknown;
  price?: unknown;
  isActive?: boolean;
}

const SERVICE_CATALOG_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,127}$/i;

export interface RazorpayOrderCreateOptions {
  amount: number;
  currency: 'INR';
  receipt: string;
  notes: {
    itemType: OrderItemType;
    itemId: string;
    userId: string;
    userEmail: string;
  };
}

export interface RazorpayCreatedOrder {
  id: string;
  amount: number | string;
  currency?: string;
  receipt?: string;
  status?: string;
}

export interface NewPaymentOrderInput {
  orderId: string;
  userId: string;
  userEmail: string;
  itemType: OrderItemType;
  itemId: string;
  amountPaise: number;
  amountRupees: number;
  currency: string;
  status: PaymentOrderStatus;
}

export interface PaymentOrderRecord {
  _id?: unknown;
  orderId: string;
  userId: { toString(): string } | string;
  userEmail: string;
  itemType: OrderItemType;
  itemId: string;
  amountPaise: number;
  amountRupees: number;
  currency: string;
  status: PaymentOrderStatus;
  paymentId?: string;
  reconciledAt?: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface RazorpayOrderDependencies {
  checkCsrf?: (req: NextRequest) => NextResponse | null;
  getUserFromRequest: (req: NextRequest) => Promise<JWTPayload | null>;
  connectDb: () => Promise<unknown>;
  enforceOrderRateLimit: (req: NextRequest, userId: string) => Promise<NextResponse | null>;
  findUserById: (id: string) => Promise<OrderUserRecord | null>;
  findProductById: (id: string) => Promise<OrderProductRecord | null>;
  findCourseById: (id: string) => Promise<OrderCourseRecord | null>;
  findServiceByIdentifier?: (identifier: string) => Promise<OrderServiceRecord | null>;
  getRazorpayCredentials: () => { keyId: string | null; keySecret: string | null };
  createGatewayOrder: (
    options: RazorpayOrderCreateOptions,
    credentials: { keyId: string; keySecret: string }
  ) => Promise<RazorpayCreatedOrder>;
  savePaymentOrder: (input: NewPaymentOrderInput) => Promise<PaymentOrderRecord>;
}

const defaultOrderCsrfCheck = (req: NextRequest): NextResponse | null =>
  enforceCsrfProtection(req, { errorKey: 'error' });

const defaultDependencies: RazorpayOrderDependencies = {
  checkCsrf: defaultOrderCsrfCheck,
  getUserFromRequest: (req) => getUserFromToken(req),
  connectDb: () => connectToDatabase(),
  enforceOrderRateLimit: (req, userId) => {
    const clientIp = getTrustedClientIp(req);
    const policies: Array<{ namespace: string; key: string; max: number; windowMs: number }> = [
      { ...RATE_LIMIT_POLICIES.RAZORPAY_ORDER_USER, key: userId },
    ];
    if (isTrustedIpIdentifier(clientIp)) {
      policies.push({ ...RATE_LIMIT_POLICIES.RAZORPAY_ORDER_IP, key: clientIp });
    }
    return enforceRateLimits(policies, { errorKey: 'error' });
  },
  findUserById: (id) =>
    User.findById(id)
      .select('_id email firstName lastName')
      .lean<OrderUserRecord | null>(),
  findProductById: (id) =>
    Product.findById(id)
      .select('_id name onSale price priceDrop isArchived')
      .lean<OrderProductRecord | null>(),
  findCourseById: (id) =>
    Course.findById(id)
      .select('_id title originalPrice discountedPrice isArchived')
      .lean<OrderCourseRecord | null>(),
  findServiceByIdentifier: async (identifier) => {
    const trimmed = identifier.trim();
    if (!trimmed) return null;

    if (mongoose.Types.ObjectId.isValid(trimmed)) {
      const byObjectId = await Service.findById(trimmed)
        .select('_id catalogId title category pricingMode price isActive')
        .lean<OrderServiceRecord | null>();
      if (byObjectId) {
        return byObjectId;
      }
    }

    if (!SERVICE_CATALOG_ID_REGEX.test(trimmed)) {
      return null;
    }

    return Service.findOne({ catalogId: trimmed })
      .select('_id catalogId title category pricingMode price isActive')
      .lean<OrderServiceRecord | null>();
  },
  getRazorpayCredentials: () => ({
    keyId: process.env.RAZORPAY_KEY_ID?.trim() || null,
    keySecret: process.env.RAZORPAY_KEY_SECRET?.trim() || null,
  }),
  createGatewayOrder: async (options, credentials) => {
    const instance = new Razorpay({
      key_id: credentials.keyId,
      key_secret: credentials.keySecret,
    });
    const order = await instance.orders.create(options);
    return order as RazorpayCreatedOrder;
  },
  savePaymentOrder: async (input) => {
    const created = await PaymentOrder.create(input);
    const plain = created.toObject() as PaymentOrderRecord & { __v?: unknown };
    delete plain.__v;
    return plain;
  },
};

function isOrderItemType(value: unknown): value is OrderItemType {
  return (
    typeof value === 'string' &&
    (VALID_ORDER_ITEM_TYPES as readonly string[]).includes(value)
  );
}

/**
 * Authenticates the caller via server-side session, resolves authoritative pricing
 * from MongoDB or the server service catalogue, and creates a Razorpay order.
 */
export async function handleCreateRazorpayOrder(
  req: NextRequest,
  overrides: Partial<RazorpayOrderDependencies> = {}
): Promise<NextResponse> {
  return withAuthNoStoreHeaders(await handleCreateRazorpayOrderInner(req, overrides));
}

function hasConflictingPublicKeyMode(serverKeyId: string): boolean {
  const publicKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.trim();
  if (!publicKeyId) return false;
  const serverMode = serverKeyId.startsWith('rzp_test_')
    ? 'test'
    : serverKeyId.startsWith('rzp_live_')
      ? 'live'
      : null;
  const publicMode = publicKeyId.startsWith('rzp_test_')
    ? 'test'
    : publicKeyId.startsWith('rzp_live_')
      ? 'live'
      : null;
  return Boolean(serverMode && publicMode && serverMode !== publicMode);
}

async function handleCreateRazorpayOrderInner(
  req: NextRequest,
  overrides: Partial<RazorpayOrderDependencies> = {}
): Promise<NextResponse> {
  const deps: RazorpayOrderDependencies = { ...defaultDependencies, ...overrides };

  try {
    const csrfError = (deps.checkCsrf ?? defaultOrderCsrfCheck)(req);
    if (csrfError) {
      return csrfError;
    }

    const tokenPayload = await deps.getUserFromRequest(req);
    if (
      !tokenPayload ||
      !tokenPayload.userId ||
      !mongoose.Types.ObjectId.isValid(tokenPayload.userId)
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const rateLimited = await deps.enforceOrderRateLimit(req, tokenPayload.userId);
    if (rateLimited) {
      return rateLimited;
    }

    await deps.connectDb();

    const dbUser = await deps.findUserById(tokenPayload.userId);
    if (!dbUser || !dbUser.email) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const parsedBody = await parseJsonObjectBody(req, {
      errorKey: 'error',
      maxBytes: DEFAULT_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const body = parsedBody.data;

    for (const forbiddenField of FORBIDDEN_CLIENT_PRICING_FIELDS) {
      if (forbiddenField in body && body[forbiddenField] !== undefined) {
        return NextResponse.json(
          { error: 'Client-supplied pricing fields are not allowed' },
          { status: 400 }
        );
      }
    }

    if (!isOrderItemType(body.itemType)) {
      return NextResponse.json({ error: 'Invalid or missing itemType' }, { status: 400 });
    }

    if (typeof body.itemId !== 'string' || !body.itemId.trim()) {
      return NextResponse.json({ error: 'itemId must be a non-empty string' }, { status: 400 });
    }

    const itemType = body.itemType;
    const itemId = body.itemId.trim();

    let amountPaise: number;
    let resolvedItemId = itemId;
    let itemName = '';

    if (itemType === 'product') {
      if (!mongoose.Types.ObjectId.isValid(itemId)) {
        return NextResponse.json({ error: 'Invalid product ID' }, { status: 400 });
      }

      const product = await deps.findProductById(itemId);
      if (!product) {
        return NextResponse.json({ error: 'Product not found' }, { status: 404 });
      }
      if (product.isArchived === true) {
        return NextResponse.json(
          { error: 'This product is archived and unavailable for purchase' },
          { status: 400 }
        );
      }

      const resolved = resolveProductPrice(product);
      amountPaise = rupeesToPaise(resolved.amountRupees, 'Product amount');
      resolvedItemId = String(product._id);
      itemName = typeof product.name === 'string' ? product.name : 'Product';
    } else if (itemType === 'course') {
      if (!mongoose.Types.ObjectId.isValid(itemId)) {
        return NextResponse.json({ error: 'Invalid course ID' }, { status: 400 });
      }

      const course = await deps.findCourseById(itemId);
      if (!course) {
        return NextResponse.json({ error: 'Course not found' }, { status: 404 });
      }
      if (course.isArchived === true) {
        return NextResponse.json(
          { error: 'This course is archived and unavailable for purchase' },
          { status: 400 }
        );
      }

      const resolved = resolveCoursePrice(course);
      amountPaise = rupeesToPaise(resolved.amountRupees, 'Course amount');
      resolvedItemId = String(course._id);
      itemName = typeof course.title === 'string' ? course.title : 'Course';
    } else {
      const expectedCategory = SERVICE_ITEM_TYPE_TO_CATEGORY[itemType];
      const isValidServiceId =
        mongoose.Types.ObjectId.isValid(itemId) || SERVICE_CATALOG_ID_REGEX.test(itemId);
      if (!isValidServiceId) {
        return NextResponse.json({ error: 'Invalid service ID' }, { status: 400 });
      }

      const lookupService =
        deps.findServiceByIdentifier ?? defaultDependencies.findServiceByIdentifier;
      const service = lookupService ? await lookupService(itemId) : null;
      if (!service) {
        return NextResponse.json({ error: 'Service not found' }, { status: 404 });
      }

      if (service.category !== expectedCategory) {
        return NextResponse.json(
          { error: `Service "${itemId}" does not match itemType "${itemType}"` },
          { status: 400 }
        );
      }

      if (service.isActive !== true) {
        return NextResponse.json(
          { error: 'This service is archived and unavailable for purchase' },
          { status: 400 }
        );
      }

      const resolved = resolveDbServicePrice(service, {
        expectedCategory,
        requireActive: true,
      });
      amountPaise = resolved.amountPaise;
      resolvedItemId = resolved.serviceId;
      itemName = resolved.name;
    }

    const { keyId, keySecret } = deps.getRazorpayCredentials();
    if (!keyId || !keySecret || hasConflictingPublicKeyMode(keyId)) {
      console.error('Razorpay order creation failed: invalid or missing Razorpay credentials');
      return NextResponse.json(
        { error: 'Payment gateway configuration error' },
        { status: 500 }
      );
    }

    const options: RazorpayOrderCreateOptions = {
      amount: amountPaise,
      currency: 'INR',
      receipt: `receipt_order_${Date.now()}`,
      notes: {
        itemType,
        itemId: resolvedItemId,
        userId: String(dbUser._id),
        userEmail: dbUser.email,
      },
    };

    const order = await deps.createGatewayOrder(options, { keyId, keySecret });
    if (!order || typeof order.id !== 'string' || !order.id.trim()) {
      console.error('Razorpay order creation returned an invalid order identifier');
      return NextResponse.json(
        { error: 'Failed to create order' },
        { status: 502 }
      );
    }

    const orderId = order.id.trim();
    const orderCurrency = order.currency || 'INR';

    // Persist the local order intent before returning checkout details.
    // Known limitation: if Razorpay creates an order and local DB persistence fails afterwards,
    // an orphan Razorpay order may exist on Razorpay without a local PaymentOrder row (blocked from checkout here).
    try {
      await deps.savePaymentOrder({
        orderId,
        userId: String(dbUser._id),
        userEmail: dbUser.email,
        itemType,
        itemId: resolvedItemId,
        amountPaise,
        amountRupees: amountPaise / 100,
        currency: orderCurrency,
        status: 'CREATED',
      });
    } catch (persistError) {
      console.error(
        'Failed to persist local PaymentOrder after Razorpay order creation:',
        sanitizeErrorForLog(persistError, { omitMessage: true })
      );
      return NextResponse.json(
        { error: 'Failed to record payment order' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        id: orderId,
        amount: amountPaise,
        amountRupees: amountPaise / 100,
        currency: orderCurrency,
        receipt: order.receipt || options.receipt,
        status: order.status || 'created',
        itemType,
        itemId: resolvedItemId,
        itemName,
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof PricingValidationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    console.error('Razorpay Order Creation Error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json({ error: 'Failed to create order' }, { status: 500 });
  }
}
