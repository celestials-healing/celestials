import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminEmail, requireAdmin, type AdminAuthResult } from './auth';
import { connectToDatabase } from './mongodb';
import { parsePaginationParams, type PaginationParams } from './pagination';
import User, { type IUserLean } from '@/models/User';
import Session from '@/models/Session';
import {
  DEFAULT_ADMIN_USERS_LIMIT,
  EMPTY_ADMIN_USERS_SUMMARY,
  MAX_ADMIN_USERS_SEARCH_LENGTH,
  USER_LOGIN_STATUS_FILTERS,
  USER_NEWSLETTER_FILTERS,
  USER_VERIFIED_FILTERS,
  escapeRegex,
  type AdminUserDetail,
  type AdminUserRow,
  type AdminUserSessionSummary,
  type AdminUsersSummary,
  type UserLoginStatusFilter,
  type UserNewsletterFilter,
  type UserVerifiedFilter,
} from './admin-users-shared';

export * from './admin-users-shared';

export interface ParsedAdminUsersParams {
  pagination: PaginationParams;
  search: string;
  loginStatus: UserLoginStatusFilter;
  verified: UserVerifiedFilter;
  newsletter: UserNewsletterFilter;
}

export type ParseAdminUsersResult =
  | { ok: true; value: ParsedAdminUsersParams }
  | { ok: false; response: NextResponse };

export interface AdminUsersBaseFilterMongoQuery {
  isVerified?: true | { $ne: true };
  subscribeNewsletter?: true | { $ne: true };
  $or?: Array<{
    firstName?: RegExp;
    lastName?: RegExp;
    email?: RegExp;
  }>;
}

export interface AdminUserRecordWithSessions {
  user: IUserLean;
  activeSessionCount: number;
}

export interface RawActiveSessionDoc {
  userId?: unknown;
  createdAt?: unknown;
  expiresAt?: unknown;
  revokedAt?: unknown;
}

interface RawSummaryAggregateRow {
  totalUsers?: unknown;
  verifiedUsers?: unknown;
  loggedInUsers?: unknown;
  newsletterSubscribers?: unknown;
}

export interface AdminUsersQueryDependencies {
  requireAdminAuth: (request: NextRequest) => Promise<AdminAuthResult>;
  connectDb: () => Promise<unknown>;
  now: () => Date;
  fetchSummary: (now: Date) => Promise<AdminUsersSummary>;
  fetchPage: (
    baseFilter: AdminUsersBaseFilterMongoQuery,
    loginStatus: UserLoginStatusFilter,
    pagination: PaginationParams,
    now: Date
  ) => Promise<{ items: AdminUserRecordWithSessions[]; totalCount: number }>;
  fetchUserById: (id: string) => Promise<IUserLean | null>;
  fetchUserActiveSessions: (
    userId: string,
    now: Date
  ) => Promise<RawActiveSessionDoc[]>;
}

function isOneOf<T extends readonly string[]>(
  allowed: T,
  value: string
): value is T[number] {
  return (allowed as readonly string[]).includes(value);
}

export function isStrictMongoObjectId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    /^[a-fA-F0-9]{24}$/.test(id) &&
    mongoose.Types.ObjectId.isValid(id)
  );
}

export function parseAdminUsersParams(searchParams: URLSearchParams): ParseAdminUsersResult {
  const paginationResult = parsePaginationParams(searchParams, {
    defaultLimit: DEFAULT_ADMIN_USERS_LIMIT,
    maxLimit: 100,
  });
  if (!paginationResult.ok) {
    return paginationResult;
  }

  const rawSearch = searchParams.get('search') ?? '';
  if (/[\x00-\x1f\x7f]/.test(rawSearch)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid search parameter' },
        { status: 400 }
      ),
    };
  }
  const search = rawSearch.trim();
  if (search.length > MAX_ADMIN_USERS_SEARCH_LENGTH) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          message: `Search query must not exceed ${MAX_ADMIN_USERS_SEARCH_LENGTH} characters`,
        },
        { status: 400 }
      ),
    };
  }

  const rawLoginStatus = searchParams.get('loginStatus') ?? 'all';
  if (!isOneOf(USER_LOGIN_STATUS_FILTERS, rawLoginStatus)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid loginStatus parameter' },
        { status: 400 }
      ),
    };
  }

  const rawVerified = searchParams.get('verified') ?? 'all';
  if (!isOneOf(USER_VERIFIED_FILTERS, rawVerified)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid verified parameter' },
        { status: 400 }
      ),
    };
  }

  const rawNewsletter = searchParams.get('newsletter') ?? 'all';
  if (!isOneOf(USER_NEWSLETTER_FILTERS, rawNewsletter)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid newsletter parameter' },
        { status: 400 }
      ),
    };
  }

  return {
    ok: true,
    value: {
      pagination: paginationResult.value,
      search,
      loginStatus: rawLoginStatus,
      verified: rawVerified,
      newsletter: rawNewsletter,
    },
  };
}

export function buildAdminUsersBaseMongoFilter(
  params: Pick<ParsedAdminUsersParams, 'search' | 'verified' | 'newsletter'>
): AdminUsersBaseFilterMongoQuery {
  const filter: AdminUsersBaseFilterMongoQuery = {};

  if (params.verified === 'verified') {
    filter.isVerified = true;
  } else if (params.verified === 'unverified') {
    filter.isVerified = { $ne: true };
  }

  if (params.newsletter === 'subscribed') {
    filter.subscribeNewsletter = true;
  } else if (params.newsletter === 'unsubscribed') {
    filter.subscribeNewsletter = { $ne: true };
  }

  if (params.search) {
    const safeRegex = new RegExp(escapeRegex(params.search), 'i');
    filter.$or = [
      { firstName: safeRegex },
      { lastName: safeRegex },
      { email: safeRegex },
    ];
  }

  return filter;
}

export function isActiveSessionRecord(
  session: Pick<RawActiveSessionDoc, 'revokedAt' | 'expiresAt'>,
  now: Date
): boolean {
  if (session.revokedAt !== null && session.revokedAt !== undefined) {
    return false;
  }
  if (!session.expiresAt) {
    return false;
  }
  const expiresDate =
    session.expiresAt instanceof Date ? session.expiresAt : new Date(String(session.expiresAt));
  if (Number.isNaN(expiresDate.getTime())) {
    return false;
  }
  return expiresDate.getTime() > now.getTime();
}

export function mapActiveSessionsToSummary(
  sessions: RawActiveSessionDoc[],
  now: Date
): AdminUserSessionSummary[] {
  const active: AdminUserSessionSummary[] = [];

  for (const session of sessions) {
    if (!isActiveSessionRecord(session, now)) {
      continue;
    }
    const expiresDate =
      session.expiresAt instanceof Date
        ? session.expiresAt
        : new Date(String(session.expiresAt));
    const createdDate =
      session.createdAt instanceof Date
        ? session.createdAt
        : session.createdAt
          ? new Date(String(session.createdAt))
          : new Date(0);

    active.push({
      createdAt: Number.isNaN(createdDate.getTime())
        ? new Date(0).toISOString()
        : createdDate.toISOString(),
      expiresAt: expiresDate.toISOString(),
      isActive: true,
    });
  }

  active.sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
  return active;
}

export function mapUserDocToAdminUserRow(
  user: IUserLean,
  activeSessionCount = 0
): AdminUserRow {
  const createdAtDate = user.createdAt instanceof Date ? user.createdAt : new Date(user.createdAt);
  const createdAtIso = Number.isNaN(createdAtDate.getTime())
    ? new Date(0).toISOString()
    : createdAtDate.toISOString();

  const lastLoginIso = user.lastLogin
    ? new Date(user.lastLogin).toISOString()
    : undefined;

  const actionTimestampIso = user.actionTimestamp
    ? new Date(user.actionTimestamp).toISOString()
    : createdAtIso;

  const verifiedAtDate = user.verifiedAt ? new Date(user.verifiedAt) : null;
  const verifiedAtIso =
    verifiedAtDate && !Number.isNaN(verifiedAtDate.getTime())
      ? verifiedAtDate.toISOString()
      : undefined;

  const isVerified = Boolean(user.isVerified);
  const verificationPending =
    !isVerified && user.requiresEmailVerification === true;

  const normalizedSessionCount =
    typeof activeSessionCount === 'number' && Number.isFinite(activeSessionCount) && activeSessionCount > 0
      ? Math.trunc(activeSessionCount)
      : 0;

  const isAdmin = isAdminEmail(user.email);

  return {
    id: String(user._id),
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    isAdmin,
    accountType: isAdmin ? 'Admin' : 'Customer',
    isVerified,
    ...(verifiedAtIso ? { verifiedAt: verifiedAtIso } : {}),
    ...(verificationPending ? { verificationPending: true } : {}),
    subscribeNewsletter: Boolean(user.subscribeNewsletter),
    lastLogin: lastLoginIso,
    createdAt: createdAtIso,
    currentlyLoggedIn: normalizedSessionCount > 0,
    activeSessionCount: normalizedSessionCount,
    actionType: user.actionType === 'login' ? 'login' : 'signup',
    actionTimestamp: actionTimestampIso,
  };
}

export function mapUserDocToAdminUserDetail(
  user: IUserLean,
  rawSessions: RawActiveSessionDoc[],
  now: Date
): AdminUserDetail {
  const activeSessions = mapActiveSessionsToSummary(rawSessions, now);
  const baseRow = mapUserDocToAdminUserRow(user, activeSessions.length);

  return {
    ...baseRow,
    activeSessions,
    nextSessionExpiresAt: activeSessions[0]?.expiresAt,
    latestSessionExpiresAt:
      activeSessions.length > 0 ? activeSessions[activeSessions.length - 1].expiresAt : undefined,
  };
}

export function normalizeAdminUsersSummary(row?: RawSummaryAggregateRow): AdminUsersSummary {
  if (!row) {
    return { ...EMPTY_ADMIN_USERS_SUMMARY };
  }
  const toNonNegInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : 0;

  const totalUsers = toNonNegInt(row.totalUsers);
  const verifiedUsers = Math.min(totalUsers, toNonNegInt(row.verifiedUsers));
  const loggedInUsers = Math.min(totalUsers, toNonNegInt(row.loggedInUsers));
  const newsletterSubscribers = Math.min(totalUsers, toNonNegInt(row.newsletterSubscribers));

  return {
    totalUsers,
    verifiedUsers,
    unverifiedUsers: totalUsers - verifiedUsers,
    loggedInUsers,
    loggedOutUsers: totalUsers - loggedInUsers,
    newsletterSubscribers,
  };
}

const defaultDeps: AdminUsersQueryDependencies = {
  requireAdminAuth: (request) => requireAdmin(request),
  connectDb: () => connectToDatabase(),
  now: () => new Date(),
  fetchSummary: async (now) => {
    const [userRows, sessionRows] = await Promise.all([
      User.aggregate<RawSummaryAggregateRow>([
        {
          $group: {
            _id: null,
            totalUsers: { $sum: 1 },
            verifiedUsers: {
              $sum: { $cond: [{ $eq: ['$isVerified', true] }, 1, 0] },
            },
            newsletterSubscribers: {
              $sum: { $cond: [{ $eq: ['$subscribeNewsletter', true] }, 1, 0] },
            },
          },
        },
      ]),
      Session.aggregate<{ loggedInUsers: number }>([
        {
          $match: {
            revokedAt: null,
            expiresAt: { $gt: now },
          },
        },
        { $group: { _id: '$userId' } },
        {
          $lookup: {
            from: User.collection.name,
            localField: '_id',
            foreignField: '_id',
            as: 'userDoc',
          },
        },
        { $match: { 'userDoc.0': { $exists: true } } },
        { $count: 'loggedInUsers' },
      ]),
    ]);

    return normalizeAdminUsersSummary({
      totalUsers: userRows[0]?.totalUsers,
      verifiedUsers: userRows[0]?.verifiedUsers,
      newsletterSubscribers: userRows[0]?.newsletterSubscribers,
      loggedInUsers: sessionRows[0]?.loggedInUsers ?? 0,
    });
  },
  fetchPage: async (baseFilter, loginStatus, pagination, now) => {
    if (loginStatus === 'all') {
      const [users, totalCount] = await Promise.all([
        User.find(baseFilter)
          .select('-password -verificationToken -verificationTokenHash -verificationTokenExpiresAt -passwordResetTokenHash -passwordResetTokenExpiresAt -__v')
          .sort({ createdAt: -1, _id: -1 })
          .skip(pagination.skip)
          .limit(pagination.limit)
          .lean<IUserLean[]>(),
        User.countDocuments(baseFilter),
      ]);

      const countMap = new Map<string, number>();
      if (users.length > 0) {
        const userObjectIds = users.map((u) => u._id);
        const sessionCounts = await Session.aggregate<{
          _id: mongoose.Types.ObjectId;
          activeSessionCount: number;
        }>([
          {
            $match: {
              userId: { $in: userObjectIds },
              revokedAt: null,
              expiresAt: { $gt: now },
            },
          },
          {
            $group: {
              _id: '$userId',
              activeSessionCount: { $sum: 1 },
            },
          },
        ]);

        for (const row of sessionCounts) {
          countMap.set(String(row._id), row.activeSessionCount);
        }
      }

      return {
        items: users.map((user) => ({
          user,
          activeSessionCount: countMap.get(String(user._id)) ?? 0,
        })),
        totalCount,
      };
    }

    type AggregatedUser = IUserLean & { activeSessionCount?: number };
    const [aggResult] = await User.aggregate<{
      users: AggregatedUser[];
      total: Array<{ count: number }>;
    }>([
      ...(Object.keys(baseFilter).length > 0 ? [{ $match: baseFilter }] : []),
      {
        $lookup: {
          from: Session.collection.name,
          let: { uid: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$userId', '$$uid'] },
                    { $eq: ['$revokedAt', null] },
                    { $gt: ['$expiresAt', now] },
                  ],
                },
              },
            },
            { $count: 'count' },
          ],
          as: '_activeSessions',
        },
      },
      {
        $addFields: {
          activeSessionCount: {
            $ifNull: [{ $arrayElemAt: ['$_activeSessions.count', 0] }, 0],
          },
        },
      },
      {
        $match:
          loginStatus === 'loggedIn'
            ? { activeSessionCount: { $gt: 0 } }
            : { activeSessionCount: 0 },
      },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $facet: {
          users: [
            { $skip: pagination.skip },
            { $limit: pagination.limit },
            {
              $project: {
                password: 0,
                verificationToken: 0,
                verificationTokenHash: 0,
                verificationTokenExpiresAt: 0,
                passwordResetTokenHash: 0,
                passwordResetTokenExpiresAt: 0,
                _activeSessions: 0,
                __v: 0,
              },
            },
          ],
          total: [{ $count: 'count' }],
        },
      },
    ]);

    const matchedUsers = aggResult?.users ?? [];
    const totalCount = aggResult?.total?.[0]?.count ?? 0;

    return {
      items: matchedUsers.map((user) => ({
        user,
        activeSessionCount:
          typeof user.activeSessionCount === 'number' ? user.activeSessionCount : 0,
      })),
      totalCount,
    };
  },
  fetchUserById: async (id) => {
    return User.findById(id)
      .select('-password -verificationToken -verificationTokenHash -verificationTokenExpiresAt -passwordResetTokenHash -passwordResetTokenExpiresAt -__v')
      .lean<IUserLean | null>();
  },
  fetchUserActiveSessions: async (userId, now) => {
    return Session.find({
      userId,
      revokedAt: null,
      expiresAt: { $gt: now },
    })
      .select('createdAt expiresAt revokedAt -_id')
      .sort({ expiresAt: 1 })
      .lean<RawActiveSessionDoc[]>();
  },
};

export const ADMIN_USERS_NO_STORE_HEADER =
  'no-store, no-cache, must-revalidate, private';

export function withNoStoreHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', ADMIN_USERS_NO_STORE_HEADER);
  return response;
}

export async function handleGetAdminUsers(
  request: NextRequest,
  overrides: Partial<AdminUsersQueryDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminUsersQueryDependencies = { ...defaultDeps, ...overrides };

  try {
    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withNoStoreHeaders(auth.response);
    }

    const { searchParams } = new URL(request.url);
    const parsedResult = parseAdminUsersParams(searchParams);
    if (!parsedResult.ok) {
      return withNoStoreHeaders(parsedResult.response);
    }

    const { pagination, search, loginStatus, verified, newsletter } = parsedResult.value;
    const baseFilter = buildAdminUsersBaseMongoFilter({
      search,
      verified,
      newsletter,
    });

    await deps.connectDb();
    const now = deps.now();

    const [{ items, totalCount }, summary] = await Promise.all([
      deps.fetchPage(baseFilter, loginStatus, pagination, now),
      deps.fetchSummary(now),
    ]);

    const transformedUsers = items.map(({ user, activeSessionCount }) =>
      mapUserDocToAdminUserRow(user, activeSessionCount)
    );

    return withNoStoreHeaders(
      NextResponse.json({
        success: true,
        users: transformedUsers,
        pagination: {
          page: pagination.page,
          limit: pagination.limit,
          totalCount,
          totalPages: Math.ceil(totalCount / pagination.limit),
        },
        summary,
        filters: {
          search,
          loginStatus,
          verified,
          newsletter,
        },
      })
    );
  } catch {
    return withNoStoreHeaders(
      NextResponse.json({ success: false, error: 'Failed to fetch users' }, { status: 500 })
    );
  }
}

export async function handleGetAdminUserDetail(
  request: NextRequest,
  context: { params?: Promise<{ id?: string }> },
  overrides: Partial<AdminUsersQueryDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminUsersQueryDependencies = { ...defaultDeps, ...overrides };

  try {
    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withNoStoreHeaders(auth.response);
    }

    const resolvedParams = context.params ? await context.params : {};
    const id = resolvedParams?.id?.trim();

    if (!isStrictMongoObjectId(id)) {
      return withNoStoreHeaders(
        NextResponse.json(
          { success: false, message: 'Invalid user ID' },
          { status: 400 }
        )
      );
    }

    await deps.connectDb();
    const now = deps.now();

    const user = await deps.fetchUserById(id);
    if (!user) {
      return withNoStoreHeaders(
        NextResponse.json(
          { success: false, message: 'User not found' },
          { status: 404 }
        )
      );
    }

    const rawSessions = await deps.fetchUserActiveSessions(id, now);
    const detail = mapUserDocToAdminUserDetail(user, rawSessions, now);

    return withNoStoreHeaders(
      NextResponse.json({
        success: true,
        user: detail,
      })
    );
  } catch {
    return withNoStoreHeaders(
      NextResponse.json(
        { success: false, message: 'Failed to fetch user details' },
        { status: 500 }
      )
    );
  }
}
