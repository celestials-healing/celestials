import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { withAuthNoStoreHeaders } from './auth';
import { connectToDatabase } from './mongodb';
import {
  settleVerifiedRazorpayPayment,
  type RazorpayVerifyDependencies,
  type SettleRazorpayPaymentInput,
  type SettleRazorpayPaymentResult,
} from './razorpay-verify';
import WebhookEvent, { type WebhookEventStatus } from '../models/WebhookEvent';
import {
  readBoundedRequestText,
  sanitizeErrorForLog,
  WEBHOOK_MAX_BODY_BYTES,
} from './validation';

export interface WebhookEventRecordData {
  _id?: unknown;
  eventId: string;
  eventType: string;
  orderId?: string;
  paymentId?: string;
  status: WebhookEventStatus;
  processedAt: Date | string;
}

export interface NewWebhookEventInput {
  eventId: string;
  eventType: string;
  orderId?: string;
  paymentId?: string;
  status: WebhookEventStatus;
  processedAt: Date;
}

export interface RazorpayWebhookDependencies {
  getWebhookSecret: () => string | null;
  connectDb: () => Promise<unknown>;
  findWebhookEventByEventId: (eventId: string) => Promise<WebhookEventRecordData | null>;
  saveWebhookEvent: (input: NewWebhookEventInput) => Promise<WebhookEventRecordData>;
  settlePayment: (
    input: SettleRazorpayPaymentInput
  ) => Promise<SettleRazorpayPaymentResult>;
  settlementOverrides?: Partial<RazorpayVerifyDependencies>;
}

const defaultDependencies: RazorpayWebhookDependencies = {
  getWebhookSecret: () => process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || null,
  connectDb: () => connectToDatabase(),
  findWebhookEventByEventId: (eventId) =>
    WebhookEvent.findOne({ eventId }).select('-__v').lean<WebhookEventRecordData | null>(),
  saveWebhookEvent: async (input) => {
    const created = await WebhookEvent.create(input);
    const plain = created.toObject() as WebhookEventRecordData & { __v?: unknown };
    delete plain.__v;
    return plain;
  },
  settlePayment: (input) => settleVerifiedRazorpayPayment(input),
};

// Serialize concurrent deliveries of the same X-Razorpay-Event-Id within a single process;
// cross-process idempotency is enforced by the unique eventId index on WebhookEvent
// alongside unique paymentId/orderId indexes on Payment and PaymentOrder.
const inFlightEventLocks = new Map<string, Promise<unknown>>();

async function withEventLock<T>(eventId: string, task: () => Promise<T>): Promise<T> {
  const previous = inFlightEventLocks.get(eventId) ?? Promise.resolve();

  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(
    () => current,
    () => current
  );
  inFlightEventLocks.set(eventId, chained);

  try {
    await previous;
    return await task();
  } finally {
    release();
    if (inFlightEventLocks.get(eventId) === chained) {
      inFlightEventLocks.delete(eventId);
    }
  }
}

export function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  webhookSecret: string
): boolean {
  const normalizedSignature = signature.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalizedSignature)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(normalizedSignature, 'hex');

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const errObj = error as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === 11000 || errObj.cause?.code === 11000;
}

function readOptionalId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 128 && !/\s/.test(trimmed)
    ? trimmed
    : undefined;
}

function extractEntityIdentifiers(payload: Record<string, unknown>): {
  orderId?: string;
  paymentId?: string;
} {
  const inner =
    payload.payload &&
    typeof payload.payload === 'object' &&
    !Array.isArray(payload.payload)
      ? (payload.payload as Record<string, unknown>)
      : null;

  const paymentWrapper =
    inner?.payment &&
    typeof inner.payment === 'object' &&
    !Array.isArray(inner.payment)
      ? (inner.payment as Record<string, unknown>)
      : null;

  const paymentEntity =
    paymentWrapper?.entity &&
    typeof paymentWrapper.entity === 'object' &&
    !Array.isArray(paymentWrapper.entity)
      ? (paymentWrapper.entity as Record<string, unknown>)
      : null;

  const orderWrapper =
    inner?.order &&
    typeof inner.order === 'object' &&
    !Array.isArray(inner.order)
      ? (inner.order as Record<string, unknown>)
      : null;

  const orderEntity =
    orderWrapper?.entity &&
    typeof orderWrapper.entity === 'object' &&
    !Array.isArray(orderWrapper.entity)
      ? (orderWrapper.entity as Record<string, unknown>)
      : null;

  const paymentId = readOptionalId(paymentEntity?.id);
  const orderId =
    readOptionalId(orderEntity?.id) ?? readOptionalId(paymentEntity?.order_id);

  return { orderId, paymentId };
}

/**
 * Verifies Razorpay raw-body webhook HMAC signature, deduplicates by X-Razorpay-Event-Id,
 * and delegates successful payments to settleVerifiedRazorpayPayment without browser cookies.
 */
export async function handleRazorpayWebhook(
  req: NextRequest,
  overrides: Partial<RazorpayWebhookDependencies> = {}
): Promise<NextResponse> {
  return withAuthNoStoreHeaders(await handleRazorpayWebhookInner(req, overrides));
}

async function handleRazorpayWebhookInner(
  req: NextRequest,
  overrides: Partial<RazorpayWebhookDependencies> = {}
): Promise<NextResponse> {
  const deps: RazorpayWebhookDependencies = { ...defaultDependencies, ...overrides };

  try {
    const webhookSecret = deps.getWebhookSecret();
    if (!webhookSecret) {
      console.error('Razorpay webhook rejected: missing RAZORPAY_WEBHOOK_SECRET');
      return NextResponse.json(
        { received: false, error: 'Webhook configuration error' },
        { status: 500 }
      );
    }

    const signature = req.headers.get('x-razorpay-signature')?.trim() || '';
    if (!signature) {
      return NextResponse.json(
        { received: false, error: 'Missing X-Razorpay-Signature header' },
        { status: 401 }
      );
    }

    const bodyRead = await readBoundedRequestText(req, {
      maxBytes: WEBHOOK_MAX_BODY_BYTES,
      errorKey: 'error',
      extraPayload: { received: false },
    });
    if (!bodyRead.ok) {
      return bodyRead.response;
    }
    const rawBody = bodyRead.text;
    if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      return NextResponse.json(
        { received: false, error: 'Invalid webhook signature' },
        { status: 401 }
      );
    }

    const eventId = readOptionalId(req.headers.get('x-razorpay-event-id'));
    if (!eventId) {
      return NextResponse.json(
        { received: false, error: 'Missing or invalid X-Razorpay-Event-Id header' },
        { status: 400 }
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { received: false, error: 'Invalid webhook JSON payload' },
        { status: 400 }
      );
    }

    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
      return NextResponse.json(
        { received: false, error: 'Invalid webhook payload object' },
        { status: 400 }
      );
    }

    const payload = parsedBody as Record<string, unknown>;
    const eventType =
      typeof payload.event === 'string' ? payload.event.trim() : '';
    if (!eventType) {
      return NextResponse.json(
        { received: false, error: 'Missing webhook event type' },
        { status: 400 }
      );
    }

    await deps.connectDb();

    return await withEventLock(eventId, async () => {
      const existingEvent = await deps.findWebhookEventByEventId(eventId);
      if (existingEvent) {
        return NextResponse.json(
          {
            received: true,
            duplicate: true,
            eventId,
            eventType: existingEvent.eventType,
          },
          { status: 200 }
        );
      }

      const { orderId, paymentId } = extractEntityIdentifiers(payload);

      let eventStatus: WebhookEventStatus = 'IGNORED';

      if (eventType === 'payment.captured' || eventType === 'order.paid') {
        if (!orderId || !paymentId) {
          return NextResponse.json(
            {
              received: false,
              error: `Missing order or payment identifier in ${eventType} payload`,
            },
            { status: 400 }
          );
        }

        const settleFn = deps.settlementOverrides
          ? (input: SettleRazorpayPaymentInput) =>
              settleVerifiedRazorpayPayment(input, deps.settlementOverrides)
          : deps.settlePayment;

        const settlement = await settleFn({
          orderId,
          paymentId,
          reconciledAt: new Date(),
        });

        if (!settlement.ok) {
          return NextResponse.json(
            {
              received: false,
              error: settlement.message,
            },
            { status: settlement.status }
          );
        }

        eventStatus = 'PROCESSED';
      } else if (eventType === 'payment.failed') {
        // Record the failed attempt event without creating a SUCCESS Payment
        // or downgrading an already PAID PaymentOrder or permanently failing the order.
        if (!orderId && !paymentId) {
          return NextResponse.json(
            {
              received: false,
              error: 'Missing payment or order identifier in payment.failed payload',
            },
            { status: 400 }
          );
        }

        eventStatus = 'PROCESSED';
      }

      try {
        await deps.saveWebhookEvent({
          eventId,
          eventType,
          ...(orderId ? { orderId } : {}),
          ...(paymentId ? { paymentId } : {}),
          status: eventStatus,
          processedAt: new Date(),
        });
      } catch (saveEventError) {
        if (isDuplicateKeyError(saveEventError)) {
          return NextResponse.json(
            {
              received: true,
              duplicate: true,
              eventId,
              eventType,
            },
            { status: 200 }
          );
        }
        throw saveEventError;
      }

      return NextResponse.json(
        {
          received: true,
          eventId,
          eventType,
          status: eventStatus,
        },
        { status: 200 }
      );
    });
  } catch (error) {
    console.error('Razorpay webhook error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json(
      { received: false, error: 'Webhook processing failed' },
      { status: 500 }
    );
  }
}
