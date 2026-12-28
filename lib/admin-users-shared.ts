export const USER_LOGIN_STATUS_FILTERS = ['all', 'loggedIn', 'loggedOut'] as const;
export type UserLoginStatusFilter = (typeof USER_LOGIN_STATUS_FILTERS)[number];

export const USER_VERIFIED_FILTERS = ['all', 'verified', 'unverified'] as const;
export type UserVerifiedFilter = (typeof USER_VERIFIED_FILTERS)[number];

export const USER_NEWSLETTER_FILTERS = ['all', 'subscribed', 'unsubscribed'] as const;
export type UserNewsletterFilter = (typeof USER_NEWSLETTER_FILTERS)[number];

export const ADMIN_USER_PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_ADMIN_USERS_LIMIT = 50;
export const MAX_ADMIN_USERS_SEARCH_LENGTH = 100;

export type AdminAccountType = 'Admin' | 'Customer';

export interface AdminUserSessionSummary {
  createdAt: string;
  expiresAt: string;
  isActive: true;
}

export interface AdminUserRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  isAdmin: boolean;
  accountType: AdminAccountType;
  isVerified: boolean;
  verifiedAt?: string;
  verificationPending?: boolean;
  subscribeNewsletter: boolean;
  lastLogin?: string;
  createdAt: string;
  currentlyLoggedIn: boolean;
  activeSessionCount: number;
  actionType: 'signup' | 'login';
  actionTimestamp: string;
}

export interface AdminUserDetail extends AdminUserRow {
  activeSessions: AdminUserSessionSummary[];
  nextSessionExpiresAt?: string;
  latestSessionExpiresAt?: string;
}

export interface AdminUsersSummary {
  totalUsers: number;
  verifiedUsers: number;
  unverifiedUsers: number;
  loggedInUsers: number;
  loggedOutUsers: number;
  newsletterSubscribers: number;
}

export interface AdminUsersPagination {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export interface AdminUsersQueryState {
  page: number;
  limit: number;
  search: string;
  loginStatus: UserLoginStatusFilter;
  verified: UserVerifiedFilter;
  newsletter: UserNewsletterFilter;
}

export const DEFAULT_ADMIN_USERS_QUERY: AdminUsersQueryState = {
  page: 1,
  limit: DEFAULT_ADMIN_USERS_LIMIT,
  search: '',
  loginStatus: 'all',
  verified: 'all',
  newsletter: 'all',
};

export const EMPTY_ADMIN_USERS_SUMMARY: AdminUsersSummary = {
  totalUsers: 0,
  verifiedUsers: 0,
  unverifiedUsers: 0,
  loggedInUsers: 0,
  loggedOutUsers: 0,
  newsletterSubscribers: 0,
};

/**
 * Escapes all regex metacharacters so user search input is treated strictly
 * as literal substring text.
 */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildAdminUsersQueryString(query: AdminUsersQueryState): string {
  const params = new URLSearchParams();
  params.set('page', String(query.page));
  params.set('limit', String(query.limit));

  const trimmedSearch = query.search.trim();
  if (trimmedSearch) {
    params.set('search', trimmedSearch);
  }
  if (query.loginStatus !== 'all') {
    params.set('loginStatus', query.loginStatus);
  }
  if (query.verified !== 'all') {
    params.set('verified', query.verified);
  }
  if (query.newsletter !== 'all') {
    params.set('newsletter', query.newsletter);
  }

  return params.toString();
}

export function isValidAdminUsersSummary(value: unknown): value is AdminUsersSummary {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  const keys: Array<keyof AdminUsersSummary> = [
    'totalUsers',
    'verifiedUsers',
    'unverifiedUsers',
    'loggedInUsers',
    'loggedOutUsers',
    'newsletterSubscribers',
  ];
  return keys.every(
    (k) => typeof s[k] === 'number' && Number.isSafeInteger(s[k]) && (s[k] as number) >= 0
  );
}

/**
 * Tracks monotonic request sequence IDs and AbortControllers so stale or
 * overlapping fetches (including background polls) cannot overwrite newer
 * search/filter results or race each other.
 */
export class AdminUsersRequestTracker {
  private latestSeq = 0;
  private inFlightCount = 0;
  private activeController: AbortController | null = null;

  begin(options: { abortPrevious: boolean }): {
    seq: number;
    controller: AbortController;
  } | null {
    if (!options.abortPrevious && this.inFlightCount > 0) {
      return null;
    }

    if (options.abortPrevious && this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }

    this.latestSeq += 1;
    this.inFlightCount += 1;
    const controller = new AbortController();
    this.activeController = controller;
    return { seq: this.latestSeq, controller };
  }

  isCurrent(seq: number, controller: AbortController): boolean {
    return !controller.signal.aborted && seq === this.latestSeq;
  }

  finish(controller: AbortController): void {
    if (this.inFlightCount > 0) {
      this.inFlightCount -= 1;
    }
    if (this.activeController === controller) {
      this.activeController = null;
    }
  }

  abortAll(): void {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    this.latestSeq += 1;
    this.inFlightCount = 0;
  }
}
