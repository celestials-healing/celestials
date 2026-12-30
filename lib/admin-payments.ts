import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, type AdminAuthResult } from './auth';
import { enforceCsrfProtection } from './csrf';
import { connectToDatabase } from './mongodb';
import { parsePaginationParams, type PaginationParams } from './pagination';
import { enforceRateLimits, RATE_LIMIT_POLICIES } from './rate-limit';
import { SERVICE_CATALOG, SERVICE_CATALOG_BY_ID } from './service-catalog';
import {
  DEFAULT_MAX_JSON_BODY_BYTES,
  parseJsonObjectBody,
  sanitizeErrorForLog,
} from './validation';
import Course from '@/models/Course';
import Payment from '@/models/Payment';
import Product from '@/models/Product';
import Service from '@/models/Service';

export const DEFAULT_ADMIN_PAYMENTS_LIMIT = 50;
export const MAX_ADMIN_PAYMENTS_SEARCH_LENGTH = 100;
export const MAX_MARK_SEEN_IDS = 100;
export const ADMIN_PAYMENT_STATUS_FILTERS = ['all', 'SUCCESS', 'FAILED'] as const;
export type AdminPaymentStatusFilter = (typeof ADMIN_PAYMENT_STATUS_FILTERS)[number];

export const UNSEEN_PAYMENT_MONGO_FILTER = {
  $or: [{ adminSeenAt: { $exists: false } }, { adminSeenAt: null }],
};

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
  adminSeenAt?: Date | string | null;
  isNew?: boolean;
  createdAt: Date | string;
}

export interface AdminPaymentsDependencies {
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  connectDb: () => Promise<unknown>;
  findMatchingServiceIdentifiers?: (search: string) => Promise<string[]>;
  fetchPage: (
    filter: AdminPaymentsMongoFilter,
    pagination: PaginationParams
  ) => Promise<{ payments: AdminPaymentRecord[]; totalCount: number }>;
  countUnseenPayments?: () => Promise<number>;
}

export interface AdminPaymentSeenDependencies {
  checkCsrf: (req: NextRequest) => NextResponse | null;
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  enforceRateLimit: (req: NextRequest, adminUserId: string) => Promise<NextResponse | null>;
  connectDb: () => Promise<unknown>;
  countUnseenPayments: () => Promise<number>;
  markPaymentsSeen: (
    ids: string[],
    seenAt: Date,
    markAllBefore?: Date | null
  ) => Promise<number>;
  now: () => Date;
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
  params: Pick<ParsedAdminPaymentsParams, 'search' | 'status'>,
  extraMatchingServiceIds: readonly string[] = []
): AdminPaymentsMongoFilter {
  const filter: AdminPaymentsMongoFilter = {};

  if (params.status === 'SUCCESS' || params.status === 'FAILED') {
    filter.status = params.status;
  }

  if (params.search) {
    const safePattern = new RegExp(escapeRegex(params.search), 'i');
    const staticServiceIds = SERVICE_CATALOG
      .filter((svc) => safePattern.test(svc.name))
      .map((svc) => svc.id);
    const matchingServiceIds = Array.from(
      new Set([
        ...staticServiceIds,
        ...extraMatchingServiceIds
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter(Boolean),
      ])
    );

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

  if (
    itemType === 'reiki-service' ||
    itemType === 'astrology-service' ||
    itemType === 'yoga-service' ||
    !itemType
  ) {
    const svc = SERVICE_CATALOG_BY_ID.get(trimmedId);
    if (svc) return svc.name;
  }

  return undefined;
}

const defaultDeps: AdminPaymentsDependencies = {
  requireAdminAuth: (req) => requireAdmin(req),
  connectDb: () => connectToDatabase(),
  findMatchingServiceIdentifiers: async (search) => {
    const trimmed = search.trim();
    if (!trimmed || mongoose.connection.readyState === 0) return [];
    const safePattern = new RegExp(escapeRegex(trimmed), 'i');
    const matches = await Service.find({ title: safePattern })
      .select('_id catalogId')
      .limit(200)
      .lean<Array<{ _id: unknown; catalogId?: string | null }>>();
    const ids: string[] = [];
    for (const svc of matches) {
      if (svc._id !== undefined && svc._id !== null) {
        ids.push(String(svc._id));
      }
      if (typeof svc.catalogId === 'string' && svc.catalogId.trim()) {
        ids.push(svc.catalogId.trim());
      }
    }
    return Array.from(new Set(ids));
  },
  fetchPage: async (filter, pagination) => {
    const [payments, totalCount] = await Promise.all([
      Payment.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .select('-__v -userId -confirmationEmailSentAt')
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
    const serviceIds = Array.from(
      new Set(
        payments
          .filter(
            (p) =>
              (p.itemType === 'reiki-service' ||
                p.itemType === 'astrology-service' ||
                p.itemType === 'yoga-service' ||
                !p.itemType) &&
              typeof p.itemId === 'string' &&
              p.itemId.trim().length > 0
          )
          .map((p) => p.itemId!.trim())
      )
    );
    const serviceObjectIds = serviceIds.filter((id) => mongoose.Types.ObjectId.isValid(id));

    const [products, courses, services] = await Promise.all([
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
      serviceIds.length > 0 && mongoose.connection.readyState !== 0
        ? Service.find({
            $or: [
              ...(serviceObjectIds.length > 0 ? [{ _id: { $in: serviceObjectIds } }] : []),
              { catalogId: { $in: serviceIds } },
            ],
          })
            .select('_id catalogId title')
            .lean<Array<{ _id: unknown; catalogId?: string | null; title?: string }>>()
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
    const serviceTitleMap = new Map<string, string>();
    for (const svc of services) {
      if (typeof svc.title === 'string' && svc.title.trim()) {
        const title = svc.title.trim();
        serviceTitleMap.set(String(svc._id), title);
        if (typeof svc.catalogId === 'string' && svc.catalogId.trim()) {
          serviceTitleMap.set(svc.catalogId.trim(), title);
        }
      }
    }

    const enriched = payments.map((p) => {
      const isNew = !p.adminSeenAt;
      if (typeof p.itemName === 'string' && p.itemName.trim()) {
        return { ...p, isNew };
      }
      const id = typeof p.itemId === 'string' ? p.itemId.trim() : '';
      let resolvedName: string | undefined;
      if (p.itemType === 'product' && id) {
        resolvedName = productNameMap.get(id);
      } else if (p.itemType === 'course' && id) {
        resolvedName = courseTitleMap.get(id);
      } else if (id) {
        resolvedName = serviceTitleMap.get(id) ?? resolveCatalogServiceName(p.itemType, id);
      }
      return resolvedName ? { ...p, itemName: resolvedName, isNew } : { ...p, isNew };
    });

    return { payments: enriched, totalCount };
  },
  countUnseenPayments: async () =>
    mongoose.connection.readyState !== 0
      ? Payment.collection.countDocuments(UNSEEN_PAYMENT_MONGO_FILTER)
      : 0,
};

const defaultSeenDeps: AdminPaymentSeenDependencies = {
  checkCsrf: (req) => enforceCsrfProtection(req, { errorKey: 'message' }),
  requireAdminAuth: (req) => requireAdmin(req),
  enforceRateLimit: (_req, adminUserId) =>
    enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.ADMIN_PAYMENTS_SEEN, key: adminUserId }],
      { errorKey: 'message', exceededMessage: 'Too many requests. Please slow down.' }
    ),
  connectDb: () => connectToDatabase(),
  countUnseenPayments: async () =>
    Payment.collection.countDocuments(UNSEEN_PAYMENT_MONGO_FILTER),
  markPaymentsSeen: async (ids, seenAt, markAllBefore) => {
    const objectIds = ids
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    if (!markAllBefore && objectIds.length === 0) return 0;

    const targetClause =
      markAllBefore && objectIds.length > 0
        ? { $or: [{ createdAt: { $lte: markAllBefore } }, { _id: { $in: objectIds } }] }
        : markAllBefore
          ? { createdAt: { $lte: markAllBefore } }
          : { _id: { $in: objectIds } };

    const result = await Payment.collection.updateMany(
      {
        $and: [UNSEEN_PAYMENT_MONGO_FILTER, targetClause],
      },
      {
        $set: { adminSeenAt: seenAt },
      }
    );
    return result.modifiedCount ?? 0;
  },
  now: () => new Date(),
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

    await deps.connectDb();

    const extraServiceIds =
      search && deps.findMatchingServiceIdentifiers
        ? await deps.findMatchingServiceIdentifiers(search)
        : [];
    const filter = buildAdminPaymentsMongoFilter({ search, status }, extraServiceIds);

    const countUnseenResolver =
      overrides.countUnseenPayments ??
      (overrides.fetchPage ? undefined : deps.countUnseenPayments);

    const [{ payments, totalCount }, unseenCount] = await Promise.all([
      deps.fetchPage(filter, pagination),
      countUnseenResolver ? countUnseenResolver() : Promise.resolve(undefined),
    ]);
    const enrichedPayments = payments.map((p) => {
      const isNew = typeof p.isNew === 'boolean' ? p.isNew : !p.adminSeenAt;
      const sanitizedBase = { ...p, isNew } as AdminPaymentRecord & {
        userId?: unknown;
        confirmationEmailSentAt?: unknown;
      };
      delete sanitizedBase.adminSeenAt;
      delete sanitizedBase.userId;
      delete sanitizedBase.confirmationEmailSentAt;

      if (typeof sanitizedBase.itemName === 'string' && sanitizedBase.itemName.trim()) {
        return sanitizedBase;
      }
      const catalogName = resolveCatalogServiceName(sanitizedBase.itemType, sanitizedBase.itemId);
      return catalogName ? { ...sanitizedBase, itemName: catalogName } : sanitizedBase;
    });

    return withPaymentsNoStore(
      NextResponse.json({
        success: true,
        payments: enrichedPayments,
        serverTime: new Date().toISOString(),
        ...(typeof unseenCount === 'number' ? { unseenCount } : {}),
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

export async function handleGetAdminPaymentUnreadCount(
  request: NextRequest,
  overrides: Partial<Pick<AdminPaymentSeenDependencies, 'requireAdminAuth' | 'connectDb' | 'countUnseenPayments'>> = {}
): Promise<NextResponse> {
  const deps = { ...defaultSeenDeps, ...overrides };

  try {
    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withPaymentsNoStore(auth.response);
    }

    await deps.connectDb();
    const unseenCount = await deps.countUnseenPayments();

    return withPaymentsNoStore(
      NextResponse.json({
        success: true,
        unseenCount,
      })
    );
  } catch (error) {
    console.error(
      'Fetch Unread Payments Error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withPaymentsNoStore(
      NextResponse.json({ success: false, message: 'Server error' }, { status: 500 })
    );
  }
}

export async function handleMarkAdminPaymentsSeen(
  request: NextRequest,
  overrides: Partial<AdminPaymentSeenDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminPaymentSeenDependencies = { ...defaultSeenDeps, ...overrides };

  try {
    const csrfError = deps.checkCsrf(request);
    if (csrfError) {
      return withPaymentsNoStore(csrfError);
    }

    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withPaymentsNoStore(auth.response);
    }

    const rateLimitRes = await deps.enforceRateLimit(request, auth.user.id);
    if (rateLimitRes) {
      return withPaymentsNoStore(rateLimitRes);
    }

    const parsedBody = await parseJsonObjectBody(request, {
      errorKey: 'message',
      maxBytes: DEFAULT_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return withPaymentsNoStore(parsedBody.response);
    }

    const rawSeenIds = parsedBody.data.seenIds;
    const rawMarkAllBefore = parsedBody.data.markAllBefore;
    const now = deps.now();

    let markAllBefore: Date | null = null;
    if (rawMarkAllBefore !== undefined && rawMarkAllBefore !== null) {
      if (
        typeof rawMarkAllBefore !== 'string' ||
        !rawMarkAllBefore.trim() ||
        rawMarkAllBefore.trim().length > 64
      ) {
        return withPaymentsNoStore(
          NextResponse.json(
            { success: false, message: 'markAllBefore must be a valid ISO timestamp string' },
            { status: 400 }
          )
        );
      }
      const parsedDate = new Date(rawMarkAllBefore);
      if (!Number.isFinite(parsedDate.getTime())) {
        return withPaymentsNoStore(
          NextResponse.json(
            { success: false, message: 'markAllBefore must be a valid ISO timestamp' },
            { status: 400 }
          )
        );
      }
      markAllBefore = parsedDate.getTime() > now.getTime() ? now : parsedDate;
    }

    if (
      rawSeenIds !== undefined &&
      (!Array.isArray(rawSeenIds) || rawSeenIds.length > MAX_MARK_SEEN_IDS)
    ) {
      return withPaymentsNoStore(
        NextResponse.json(
          {
            success: false,
            message: `seenIds must be an array of at most ${MAX_MARK_SEEN_IDS} payment IDs`,
          },
          { status: 400 }
        )
      );
    }

    const seenIds: string[] = [];
    if (Array.isArray(rawSeenIds)) {
      for (const rawId of rawSeenIds) {
        if (typeof rawId !== 'string') {
          return withPaymentsNoStore(
            NextResponse.json(
              { success: false, message: 'Each seenId must be a valid payment ID string' },
              { status: 400 }
            )
          );
        }
        const trimmed = rawId.trim();
        if (!mongoose.Types.ObjectId.isValid(trimmed)) {
          return withPaymentsNoStore(
            NextResponse.json(
              { success: false, message: 'Each seenId must be a valid payment ID' },
              { status: 400 }
            )
          );
        }
        seenIds.push(trimmed);
      }
    }

    const uniqueSeenIds = Array.from(new Set(seenIds));
    if (uniqueSeenIds.length === 0 && !markAllBefore) {
      return withPaymentsNoStore(
        NextResponse.json(
          {
            success: false,
            message: `seenIds must be a non-empty array of at most ${MAX_MARK_SEEN_IDS} payment IDs`,
          },
          { status: 400 }
        )
      );
    }

    await deps.connectDb();
    const markedCount = await deps.markPaymentsSeen(uniqueSeenIds, now, markAllBefore);
    const unseenCount = await deps.countUnseenPayments();

    return withPaymentsNoStore(
      NextResponse.json({
        success: true,
        markedCount,
        unseenCount,
      })
    );
  } catch (error) {
    console.error(
      'Mark Payments Seen Error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withPaymentsNoStore(
      NextResponse.json({ success: false, message: 'Server error' }, { status: 500 })
    );
  }
}
