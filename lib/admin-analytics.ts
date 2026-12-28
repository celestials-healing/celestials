import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, withAuthNoStoreHeaders, type AdminAuthResult } from './auth';
import { connectToDatabase } from './mongodb';
import { sanitizeErrorForLog } from './validation';
import Payment from '@/models/Payment';
import {
  ANALYTICS_TIMEZONE,
  buildAnalyticsSummaryFromBuckets,
  isValidAdminAnalytics,
  isValidMonthlyBucket,
  type MonthlyPaymentBucket,
} from './admin-analytics-shared';

export * from './admin-analytics-shared';

export interface AdminAnalyticsDependencies {
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  connectDb: () => Promise<unknown>;
  fetchMonthlyBuckets: () => Promise<MonthlyPaymentBucket[]>;
  now: () => Date;
}

interface RawMongoMonthlyAggregateRow {
  _id?: {
    year?: unknown;
    month?: unknown;
  };
  orders?: unknown;
  revenue?: unknown;
}

const defaultDeps: AdminAnalyticsDependencies = {
  requireAdminAuth: (req) => requireAdmin(req),
  connectDb: () => connectToDatabase(),
  fetchMonthlyBuckets: async () => {
    const rows = await Payment.aggregate<RawMongoMonthlyAggregateRow>([
      {
        $match: {
          status: 'SUCCESS',
          amount: { $gt: 0 },
          createdAt: { $type: 'date' },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: { date: '$createdAt', timezone: ANALYTICS_TIMEZONE } },
            month: { $month: { date: '$createdAt', timezone: ANALYTICS_TIMEZONE } },
          },
          orders: { $sum: 1 },
          revenue: { $sum: '$amount' },
        },
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } },
    ]);

    return rows
      .map((row) => ({
        year: Number(row._id?.year),
        month: Number(row._id?.month),
        orders: Number(row.orders),
        revenue: Number(row.revenue),
      }))
      .filter(isValidMonthlyBucket);
  },
  now: () => new Date(),
};

export async function handleGetAdminAnalytics(
  req: NextRequest,
  overrides: Partial<AdminAnalyticsDependencies> = {}
): Promise<NextResponse> {
  return withAuthNoStoreHeaders(await handleGetAdminAnalyticsInner(req, overrides));
}

async function handleGetAdminAnalyticsInner(
  req: NextRequest,
  overrides: Partial<AdminAnalyticsDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminAnalyticsDependencies = { ...defaultDeps, ...overrides };

  try {
    const auth = await deps.requireAdminAuth(req);
    if (!auth.authorized) {
      return auth.response;
    }

    await deps.connectDb();
    const buckets = await deps.fetchMonthlyBuckets();
    const analytics = buildAnalyticsSummaryFromBuckets(buckets, deps.now());

    if (!isValidAdminAnalytics(analytics)) {
      console.error('Computed invalid admin analytics structure');
      return NextResponse.json(
        { success: false, message: 'Unable to compute analytics' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        analytics,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error(
      'Admin analytics fetch error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return NextResponse.json(
      { success: false, message: 'Server error while loading analytics' },
      { status: 500 }
    );
  }
}
