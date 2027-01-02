import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { withAuthNoStoreHeaders } from './auth';
import {
  DEFAULT_RECONCILE_BATCH_SIZE,
  reconcilePendingPaymentOrders,
  type ReconcileDependencies,
} from './razorpay-reconcile';
import { sanitizeErrorForLog } from './validation';

const MIN_CRON_SECRET_LENGTH = 32;

export interface CronReconcileDependencies {
  getCronSecret: () => string | null;
  reconcileOrders: typeof reconcilePendingPaymentOrders;
  reconcileOverrides?: Partial<ReconcileDependencies>;
}

const defaultDeps: CronReconcileDependencies = {
  getCronSecret: () => process.env.CRON_SECRET?.trim() || null,
  reconcileOrders: (limit, overrides) => reconcilePendingPaymentOrders(limit, overrides),
};

function timingSafeBearerMatch(headerValue: string | null, expectedSecret: string): boolean {
  if (!headerValue) return false;
  const match = headerValue.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const providedSecret = match[1]?.trim() ?? '';
  if (!providedSecret) return false;

  const expectedDigest = crypto.createHash('sha256').update(expectedSecret, 'utf8').digest();
  const providedDigest = crypto.createHash('sha256').update(providedSecret, 'utf8').digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

/**
 * Cron-triggered payment reconciliation handler.
 * Fails closed (503) if CRON_SECRET is unconfigured or too weak, and requires
 * constant-time Bearer token authentication before running reconcilePendingPaymentOrders.
 */
export async function handleCronReconcilePayments(
  req: NextRequest,
  overrides: Partial<CronReconcileDependencies> = {}
): Promise<NextResponse> {
  return withAuthNoStoreHeaders(await handleCronReconcilePaymentsInner(req, overrides));
}

async function handleCronReconcilePaymentsInner(
  req: NextRequest,
  overrides: Partial<CronReconcileDependencies>
): Promise<NextResponse> {
  const deps: CronReconcileDependencies = { ...defaultDeps, ...overrides };

  try {
    const cronSecret = deps.getCronSecret();
    if (!cronSecret || cronSecret.length < MIN_CRON_SECRET_LENGTH) {
      return NextResponse.json(
        { success: false, message: 'Cron reconciliation is not configured' },
        { status: 503 }
      );
    }

    if (!timingSafeBearerMatch(req.headers.get('authorization'), cronSecret)) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' },
        { status: 401 }
      );
    }

    const result = await deps.reconcileOrders(
      DEFAULT_RECONCILE_BATCH_SIZE,
      deps.reconcileOverrides
    );
    if (!result.ok) {
      return NextResponse.json(
        { success: false, message: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(
      {
        success: true,
        summary: result.summary,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error(
      'Cron payment reconciliation error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return NextResponse.json(
      { success: false, message: 'Failed to reconcile payments' },
      { status: 500 }
    );
  }
}
