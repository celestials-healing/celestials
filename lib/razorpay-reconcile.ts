import Razorpay from 'razorpay';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, withAuthNoStoreHeaders, type AdminAuthResult } from './auth';
import { enforceCsrfProtection } from './csrf';
import { connectToDatabase } from './mongodb';
import {
  settleVerifiedRazorpayPayment,
  type PaymentOrderRecordData,
  type RazorpayFetchedPayment,
  type RazorpayVerifyDependencies,
  type SettleRazorpayPaymentInput,
  type SettleRazorpayPaymentResult,
} from './razorpay-verify';
import PaymentOrder from '../models/PaymentOrder';
import { enforceRateLimits, RATE_LIMIT_POLICIES } from './rate-limit';
import {
  DEFAULT_MAX_JSON_BODY_BYTES,
  readBoundedRequestText,
  sanitizeErrorForLog,
} from './validation';

export const DEFAULT_RECONCILE_BATCH_SIZE = 25;
export const MAX_RECONCILE_BATCH_SIZE = 50;

const FORBIDDEN_RECONCILE_FIELDS = [
  'amount',
  'amountPaise',
  'amountRupees',
  'price',
  'userId',
  'userEmail',
  'userName',
  'user',
  'orderId',
  'paymentId',
  'status',
  'itemType',
  'itemId',
] as const;

export type ReconcileOrderOutcome =
  | 'recovered'
  | 'already_paid'
  | 'pending_or_failed'
  | 'error';

export interface ReconcileOrderDetail {
  orderId: string;
  outcome: ReconcileOrderOutcome;
  paymentId?: string;
  message?: string;
}

export interface ReconcileSummary {
  ordersInspected: number;
  recovered: number;
  alreadyPaid: number;
  pendingOrFailed: number;
  errors: number;
  batchLimit: number;
}

export interface RazorpayOrderPaymentsResponse {
  entity?: string;
  count?: number;
  items: RazorpayFetchedPayment[];
}

export interface ReconcileDependencies {
  checkCsrf?: (req: NextRequest) => NextResponse | null;
  enforceReconcileRateLimit?: (
    req: NextRequest,
    adminUserId: string
  ) => Promise<NextResponse | null>;
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  connectDb: () => Promise<unknown>;
  findPendingPaymentOrders: (limit: number) => Promise<PaymentOrderRecordData[]>;
  getRazorpayCredentials: () => { keyId: string | null; keySecret: string | null };
  fetchOrderPayments: (
    orderId: string,
    credentials: { keyId: string; keySecret: string }
  ) => Promise<RazorpayOrderPaymentsResponse>;
  settlePayment: (
    input: SettleRazorpayPaymentInput
  ) => Promise<SettleRazorpayPaymentResult>;
  markPaymentOrderChecked: (orderId: string, checkedAt: Date) => Promise<void>;
  settlementOverrides?: Partial<RazorpayVerifyDependencies>;
}

const defaultReconcileCsrfCheck = (req: NextRequest): NextResponse | null =>
  enforceCsrfProtection(req);

const defaultDependencies: ReconcileDependencies = {
  checkCsrf: defaultReconcileCsrfCheck,
  enforceReconcileRateLimit: (_req, adminUserId) =>
    enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.RAZORPAY_RECONCILE_ADMIN, key: adminUserId }],
      { exceededMessage: 'Too many reconciliation requests. Please try again later.' }
    ),
  requireAdminAuth: (req) => requireAdmin(req),
  connectDb: () => connectToDatabase(),
  findPendingPaymentOrders: (limit) =>
    PaymentOrder.find({ status: 'CREATED' })
      .sort({ lastReconciledAt: 1, createdAt: 1 })
      .limit(limit)
      .select('-__v')
      .lean<PaymentOrderRecordData[]>(),
  getRazorpayCredentials: () => ({
    keyId: process.env.RAZORPAY_KEY_ID?.trim() || null,
    keySecret: process.env.RAZORPAY_KEY_SECRET?.trim() || null,
  }),
  fetchOrderPayments: async (orderId, credentials) => {
    const instance = new Razorpay({
      key_id: credentials.keyId,
      key_secret: credentials.keySecret,
    });
    const result = await instance.orders.fetchPayments(orderId);
    return result as unknown as RazorpayOrderPaymentsResponse;
  },
  settlePayment: (input) => settleVerifiedRazorpayPayment(input),
  markPaymentOrderChecked: async (orderId, checkedAt) => {
    await PaymentOrder.updateOne(
      { orderId, status: 'CREATED' },
      { $set: { lastReconciledAt: checkedAt } }
    );
  },
};

function selectCapturedPayment(
  items: RazorpayFetchedPayment[],
  orderId: string
): {
  capturedCandidate: RazorpayFetchedPayment | null;
  hasRefundedCaptured: boolean;
} {
  let hasRefundedCaptured = false;

  for (const item of items) {
    if (!item || item.order_id !== orderId || item.status !== 'captured') {
      continue;
    }

    if (typeof item.amount_refunded === 'number' && item.amount_refunded > 0) {
      hasRefundedCaptured = true;
      continue;
    }

    return { capturedCandidate: item, hasRefundedCaptured };
  }

  return { capturedCandidate: null, hasRefundedCaptured };
}

/**
 * Queries a bounded batch of local CREATED PaymentOrder records, inspects their
 * Razorpay payments via orders.fetchPayments, and settles verified captured payments
 * using the shared settleVerifiedRazorpayPayment helper.
 */
export async function reconcilePendingPaymentOrders(
  batchLimit = DEFAULT_RECONCILE_BATCH_SIZE,
  overrides: Partial<ReconcileDependencies> = {}
): Promise<{ ok: true; summary: ReconcileSummary; results: ReconcileOrderDetail[] } | { ok: false; status: 400 | 500; error: string }> {
  const deps: ReconcileDependencies = { ...defaultDependencies, ...overrides };

  if (
    !Number.isInteger(batchLimit) ||
    batchLimit < 1 ||
    batchLimit > MAX_RECONCILE_BATCH_SIZE
  ) {
    return {
      ok: false,
      status: 400,
      error: `limit must be an integer between 1 and ${MAX_RECONCILE_BATCH_SIZE}`,
    };
  }

  const creds = deps.getRazorpayCredentials();
  if (!creds.keyId || !creds.keySecret) {
    console.error('Payment reconciliation failed: missing Razorpay credentials');
    return {
      ok: false,
      status: 500,
      error: 'Payment gateway configuration error',
    };
  }

  await deps.connectDb();

  const pendingOrders = await deps.findPendingPaymentOrders(batchLimit);
  const summary: ReconcileSummary = {
    ordersInspected: pendingOrders.length,
    recovered: 0,
    alreadyPaid: 0,
    pendingOrFailed: 0,
    errors: 0,
    batchLimit,
  };
  const results: ReconcileOrderDetail[] = [];

  const settleFn = deps.settlementOverrides
    ? (input: SettleRazorpayPaymentInput) =>
        settleVerifiedRazorpayPayment(input, deps.settlementOverrides)
    : deps.settlePayment;

  for (const order of pendingOrders) {
    const attemptTime = new Date();
    let shouldMarkChecked = true;
    let paymentsResponse: RazorpayOrderPaymentsResponse;
    try {
      paymentsResponse = await deps.fetchOrderPayments(order.orderId, {
        keyId: creds.keyId,
        keySecret: creds.keySecret,
      });
    } catch (gatewayError) {
      console.error(
        `Razorpay reconciliation fetchPayments failed for ${order.orderId}:`,
        sanitizeErrorForLog(gatewayError, { omitMessage: true })
      );
      summary.errors += 1;
      results.push({
        orderId: order.orderId,
        outcome: 'error',
        message: 'Failed to retrieve payment status from gateway',
      });
      try {
        await deps.markPaymentOrderChecked(order.orderId, attemptTime);
      } catch (markErr) {
        console.error(
          `Failed to update lastReconciledAt for ${order.orderId}:`,
          sanitizeErrorForLog(markErr, { omitMessage: true })
        );
      }
      continue;
    }

    const items = Array.isArray(paymentsResponse?.items) ? paymentsResponse.items : [];
    const { capturedCandidate, hasRefundedCaptured } = selectCapturedPayment(
      items,
      order.orderId
    );

    if (!capturedCandidate) {
      summary.pendingOrFailed += 1;
      results.push({
        orderId: order.orderId,
        outcome: 'pending_or_failed',
        message: hasRefundedCaptured
          ? 'Payment was refunded and cannot be marked paid'
          : 'No captured payment found for order',
      });
      try {
        await deps.markPaymentOrderChecked(order.orderId, attemptTime);
      } catch (markErr) {
        console.error(
          `Failed to update lastReconciledAt for ${order.orderId}:`,
          sanitizeErrorForLog(markErr, { omitMessage: true })
        );
      }
      continue;
    }

    try {
      const settlement = await settleFn({
        orderId: order.orderId,
        paymentId: capturedCandidate.id,
        reconciledAt: attemptTime,
      });

      if (!settlement.ok) {
        if (settlement.status === 400 && settlement.message.toLowerCase().includes('refund')) {
          summary.pendingOrFailed += 1;
          results.push({
            orderId: order.orderId,
            paymentId: capturedCandidate.id,
            outcome: 'pending_or_failed',
            message: settlement.message,
          });
        } else {
          summary.errors += 1;
          results.push({
            orderId: order.orderId,
            paymentId: capturedCandidate.id,
            outcome: 'error',
            message: settlement.message,
          });
        }
      } else {
        shouldMarkChecked = false;
        if (settlement.alreadySettled) {
          summary.alreadyPaid += 1;
          results.push({
            orderId: order.orderId,
            paymentId: capturedCandidate.id,
            outcome: 'already_paid',
          });
        } else {
          summary.recovered += 1;
          results.push({
            orderId: order.orderId,
            paymentId: capturedCandidate.id,
            outcome: 'recovered',
          });
        }
      }
    } catch (settlementError) {
      console.error(
        `Razorpay reconciliation settlement failed for ${order.orderId}:`,
        sanitizeErrorForLog(settlementError, { omitMessage: true })
      );
      summary.errors += 1;
      results.push({
        orderId: order.orderId,
        paymentId: capturedCandidate.id,
        outcome: 'error',
        message: 'Unexpected settlement error',
      });
    }

    if (shouldMarkChecked) {
      try {
        await deps.markPaymentOrderChecked(order.orderId, attemptTime);
      } catch (markErr) {
        console.error(
          `Failed to update lastReconciledAt for ${order.orderId}:`,
          sanitizeErrorForLog(markErr, { omitMessage: true })
        );
      }
    }
  }

  return { ok: true, summary, results };
}

/**
 * Admin-authenticated POST handler for triggering bounded batch payment reconciliation.
 */
export async function handleAdminReconcilePayments(
  req: NextRequest,
  overrides: Partial<ReconcileDependencies> = {}
): Promise<NextResponse> {
  return withAuthNoStoreHeaders(await handleAdminReconcilePaymentsInner(req, overrides));
}

async function handleAdminReconcilePaymentsInner(
  req: NextRequest,
  overrides: Partial<ReconcileDependencies> = {}
): Promise<NextResponse> {
  const deps: ReconcileDependencies = { ...defaultDependencies, ...overrides };

  try {
    const csrfError = (deps.checkCsrf ?? defaultReconcileCsrfCheck)(req);
    if (csrfError) {
      return csrfError;
    }

    const auth = await deps.requireAdminAuth(req);
    if (!auth.authorized) {
      return auth.response;
    }

    const rateLimited = await (
      deps.enforceReconcileRateLimit ?? defaultDependencies.enforceReconcileRateLimit!
    )(req, auth.user.id);
    if (rateLimited) {
      return rateLimited;
    }

    let batchLimit = DEFAULT_RECONCILE_BATCH_SIZE;
    const boundedRead = await readBoundedRequestText(req, {
      maxBytes: DEFAULT_MAX_JSON_BODY_BYTES,
    });
    if (!boundedRead.ok) {
      return boundedRead.response;
    }
    const rawText = boundedRead.text;

    if (rawText.trim().length > 0) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        return NextResponse.json(
          { success: false, message: 'Invalid JSON payload' },
          { status: 400 }
        );
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json(
          { success: false, message: 'Invalid request body' },
          { status: 400 }
        );
      }

      const body = parsed as Record<string, unknown>;
      for (const forbidden of FORBIDDEN_RECONCILE_FIELDS) {
        if (forbidden in body && body[forbidden] !== undefined) {
          return NextResponse.json(
            {
              success: false,
              message: 'Arbitrary payment, amount, or ownership fields are not allowed',
            },
            { status: 400 }
          );
        }
      }

      if ('limit' in body && body.limit !== undefined) {
        if (typeof body.limit !== 'number') {
          return NextResponse.json(
            { success: false, message: 'limit must be a number' },
            { status: 400 }
          );
        }
        batchLimit = body.limit;
      }
    }

    const result = await reconcilePendingPaymentOrders(batchLimit, deps);
    if (!result.ok) {
      return NextResponse.json(
        { success: false, message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      summary: result.summary,
      results: result.results,
    });
  } catch (error) {
    console.error(
      'Admin Payment Reconciliation Error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return NextResponse.json(
      { success: false, message: 'Failed to reconcile payments' },
      { status: 500 }
    );
  }
}
