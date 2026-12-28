import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, type AdminAuthResult } from './auth';
import { connectToDatabase } from './mongodb';
import { parsePaginationParams, type PaginationParams } from './pagination';
import { SERVICE_CATALOG, SERVICE_CATALOG_BY_ID } from './service-catalog';
import { sanitizeErrorForLog } from './validation';
import Course from '@/models/Course';
import Payment from '@/models/Payment';
import Product from '@/models/Product';

export const DEFAULT_ADMIN_PAYMENTS_LIMIT = 50;
export const MAX_ADMIN_PAYMENTS_SEARCH_LENGTH = 100;
export const ADMIN_PAYMENT_STATUS_FILTERS = ['all', 'SUCCESS', 'FAILED'] as const;
export type AdminPaymentStatusFilter = (typeof ADMIN_PAYMENT_STATUS_FILTERS)[number];

export const ADMIN_PAYMENTS_NO_STORE_HEADER =
  'no-store, no-cache, must-revalidate, private';

export function withPaymentsNoStore(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', ADMIN_PAYMENTS_NO_STORE_HEADER);
  response.headers.set('Pragma', 'no-cache');
  return response;
}

export interface ParsedAdminPaymentsParams {
  pagination: PaginationParams;
  search: string;
  status: AdminPaymentStatusFilter;
}

export type ParseAdminPaymentsResult =
  | { ok: true; value: ParsedAdminPaymentsParams }
  | { ok: false; response: NextResponse };

export interface AdminPaymentsMongoFilter {
  status?: 'SUCCESS' | 'FAILED';
  $or?: Array<{
    orderId?: RegExp;
    paymentId?: RegExp;
    userEmail?: RegExp;
    userName?: RegExp;
    itemId?: { $in: string[] };
  }>;
}

export interface AdminPaymentRecord {
  _id: unknown;
  orderId: string;
  paymentId: string;
  amount: number;
  userEmail: string;
  userName: string;
  itemType?: string;
  itemId?: string;
  itemName?: string;
  status: string;
  createdAt: Date | string;
}

export interface AdminPaymentsDependencies {
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  connectDb: () => Promise<unknown>;
  fetchPage: (
    filter: AdminPaymentsMongoFilter,
    pagination: PaginationParams
  ) => Promise<{ payments: AdminPaymentRecord[]; totalCount: number }>;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseAdminPaymentsParams(
  searchParams: URLSearchParams
): ParseAdminPaymentsResult {
  const paginationResult = parsePaginationParams(searchParams, {
    defaultLimit: DEFAULT_ADMIN_PAYMENTS_LIMIT,
    maxLimit: 100,
  });
  if (!paginationResult.ok) {
    return paginationResult;
  }

  const rawSearch = (searchParams.get('search') ?? '').trim();
  if (rawSearch.includes('\0') || rawSearch.length > MAX_ADMIN_PAYMENTS_SEARCH_LENGTH) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          message: `Search query must not exceed ${MAX_ADMIN_PAYMENTS_SEARCH_LENGTH} characters`,
        },
        { status: 400 }
      ),
    };
  }

  const rawStatus = (searchParams.get('status') ?? 'all').trim();
  if (!(ADMIN_PAYMENT_STATUS_FILTERS as readonly string[]).includes(rawStatus)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid status filter parameter' },
        { status: 400 }
      ),
    };
  }

  return {
    ok: true,
    value: {
      pagination: paginationResult.value,
      search: rawSearch,
      status: rawStatus as AdminPaymentStatusFilter,
    },
  };
}

export function buildAdminPaymentsMongoFilter(
  params: Pick<ParsedAdminPaymentsParams, 'search' | 'status'>
): AdminPaymentsMongoFilter {
  const filter: AdminPaymentsMongoFilter = {};

  if (params.status === 'SUCCESS' || params.status === 'FAILED') {
    filter.status = params.status;
  }

  if (params.search) {
    const safePattern = new RegExp(escapeRegex(params.search), 'i');
    const matchingServiceIds = SERVICE_CATALOG
      .filter((svc) => safePattern.test(svc.name))
      .map((svc) => svc.id);

    filter.$or = [
      { orderId: safePattern },
      { paymentId: safePattern },
      { userEmail: safePattern },
      { userName: safePattern },
      ...(matchingServiceIds.length > 0
        ? [{ itemId: { $in: matchingServiceIds } }]
        : []),
    ];
  }

  return filter;
}

export function resolveCatalogServiceName(
  itemType: unknown,
  itemId: unknown
): string | undefined {
  if (typeof itemId !== 'string' || !itemId.trim()) return undefined;
  const trimmedId = itemId.trim();

  if (itemType === 'reiki-service' || itemType === 'astrology-service' || !itemType) {
    const svc = SERVICE_CATALOG_BY_ID.get(trimmedId);
    if (svc) return svc.name;
  }

  return undefined;
}

const defaultDeps: AdminPaymentsDependencies = {
  requireAdminAuth: (req) => requireAdmin(req),
  connectDb: () => connectToDatabase(),
  fetchPage: async (filter, pagination) => {
    const [payments, totalCount] = await Promise.all([
      Payment.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .select('-__v')
        .lean<AdminPaymentRecord[]>(),
      Payment.countDocuments(filter),
    ]);

    const productIds = Array.from(
      new Set(
        payments
          .filter(
            (p) =>
              p.itemType === 'product' &&
              typeof p.itemId === 'string' &&
              mongoose.Types.ObjectId.isValid(p.itemId.trim())
          )
          .map((p) => p.itemId!.trim())
      )
    );
    const courseIds = Array.from(
      new Set(
        payments
          .filter(
            (p) =>
              p.itemType === 'course' &&
              typeof p.itemId === 'string' &&
              mongoose.Types.ObjectId.isValid(p.itemId.trim())
          )
          .map((p) => p.itemId!.trim())
      )
    );

    const [products, courses] = await Promise.all([
      productIds.length > 0
        ? Product.find({ _id: { $in: productIds } })
            .select('_id name')
            .lean<Array<{ _id: unknown; name?: string }>>()
        : Promise.resolve([]),
      courseIds.length > 0
        ? Course.find({ _id: { $in: courseIds } })
            .select('_id title')
            .lean<Array<{ _id: unknown; title?: string }>>()
        : Promise.resolve([]),
    ]);

    const productNameMap = new Map(
      products
        .filter((prod) => typeof prod.name === 'string' && prod.name.trim())
        .map((prod) => [String(prod._id), prod.name!.trim()])
    );
    const courseTitleMap = new Map(
      courses
        .filter((course) => typeof course.title === 'string' && course.title.trim())
        .map((course) => [String(course._id), course.title!.trim()])
    );

    const enriched = payments.map((p) => {
      if (typeof p.itemName === 'string' && p.itemName.trim()) {
        return p;
      }
      const id = typeof p.itemId === 'string' ? p.itemId.trim() : '';
      let resolvedName = resolveCatalogServiceName(p.itemType, id);
      if (!resolvedName && p.itemType === 'product' && id) {
        resolvedName = productNameMap.get(id);
      } else if (!resolvedName && p.itemType === 'course' && id) {
        resolvedName = courseTitleMap.get(id);
      }
      return resolvedName ? { ...p, itemName: resolvedName } : p;
    });

    return { payments: enriched, totalCount };
  },
};

export async function handleGetAdminPayments(
  request: NextRequest,
  overrides: Partial<AdminPaymentsDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminPaymentsDependencies = { ...defaultDeps, ...overrides };

  try {
    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withPaymentsNoStore(auth.response);
    }

    const { searchParams } = new URL(request.url);
    const parsedResult = parseAdminPaymentsParams(searchParams);
    if (!parsedResult.ok) {
      return withPaymentsNoStore(parsedResult.response);
    }

    const { pagination, search, status } = parsedResult.value;
    const filter = buildAdminPaymentsMongoFilter({ search, status });

    await deps.connectDb();

    const { payments, totalCount } = await deps.fetchPage(filter, pagination);
    const enrichedPayments = payments.map((p) => {
      if (typeof p.itemName === 'string' && p.itemName.trim()) {
        return p;
      }
      const catalogName = resolveCatalogServiceName(p.itemType, p.itemId);
      return catalogName ? { ...p, itemName: catalogName } : p;
    });

    return withPaymentsNoStore(
      NextResponse.json({
        success: true,
        payments: enrichedPayments,
        pagination: {
          page: pagination.page,
          limit: pagination.limit,
          totalCount,
          totalPages: Math.ceil(totalCount / pagination.limit),
        },
        filters: {
          search,
          status,
        },
      })
    );
  } catch (error) {
    console.error(
      'Fetch Payments Error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withPaymentsNoStore(
      NextResponse.json({ success: false, message: 'Server error' }, { status: 500 })
    );
  }
}
