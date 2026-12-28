'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  User,
  Mail,
  Calendar,
  CheckCircle,
  XCircle,
  Loader2,
  RefreshCw,
  LogIn,
  LogOut,
  Search,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Users as UsersIcon,
  Eye,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import {
  ADMIN_USER_PAGE_SIZES,
  AdminUsersRequestTracker,
  DEFAULT_ADMIN_USERS_QUERY,
  EMPTY_ADMIN_USERS_SUMMARY,
  MAX_ADMIN_USERS_SEARCH_LENGTH,
  buildAdminUsersQueryString,
  isValidAdminUsersSummary,
  type AdminUserRow,
  type AdminUsersPagination,
  type AdminUsersQueryState,
  type AdminUsersSummary,
  type UserLoginStatusFilter,
  type UserVerifiedFilter,
} from '@/lib/admin-users-shared';
import AdminShell from '../_components/AdminShell';
import AdminPageHeader from '../_components/AdminPageHeader';
import UserDetailsModal, { AccountTypeBadge } from './UserDetailsModal';

const POLL_INTERVAL_MS = 10_000;
const SEARCH_DEBOUNCE_MS = 300;

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [summary, setSummary] = useState<AdminUsersSummary>(EMPTY_ADMIN_USERS_SUMMARY);
  const [pagination, setPagination] = useState<AdminUsersPagination>({
    page: DEFAULT_ADMIN_USERS_QUERY.page,
    limit: DEFAULT_ADMIN_USERS_QUERY.limit,
    totalCount: 0,
    totalPages: 0,
  });

  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState<AdminUsersQueryState>(DEFAULT_ADMIN_USERS_QUERY);
  const [selectedUser, setSelectedUser] = useState<AdminUserRow | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState('');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [syncGeneration, setSyncGeneration] = useState(0);

  const [tracker] = useState(() => new AdminUsersRequestTracker());
  const mountedRef = useRef(true);

  // Debounce search input updates and reset pagination to page 1 when search text changes
  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setQuery((prev) => {
        if (prev.search === trimmed) return prev;
        setIsFetching(true);
        return { ...prev, search: trimmed, page: 1 };
      });
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      tracker.abortAll();
    };
  }, [tracker]);

  // Fetch when query parameters change or manual refresh is triggered, and poll while tab is visible
  useEffect(() => {
    const runFetch = async (mode: 'query' | 'poll') => {
      const req = tracker.begin({ abortPrevious: mode === 'query' });
      if (!req) return;

      try {
        const qs = buildAdminUsersQueryString(query);
        const response = await fetch(`/api/auth/Users?${qs}`, {
          credentials: 'include',
          headers: apiClient.getAuthHeaders(),
          cache: 'no-store',
          signal: req.controller.signal,
        });

        if (!mountedRef.current || !tracker.isCurrent(req.seq, req.controller)) {
          return;
        }

        if (response.status === 401 || response.status === 403) {
          setUsers([]);
          setSummary(EMPTY_ADMIN_USERS_SUMMARY);
          setPagination({
            page: query.page,
            limit: query.limit,
            totalCount: 0,
            totalPages: 0,
          });
          setError('Unauthorized: Administrator access required');
          return;
        }

        const data = await response.json();
        if (!mountedRef.current || !tracker.isCurrent(req.seq, req.controller)) {
          return;
        }

        if (response.ok && data.success && Array.isArray(data.users)) {
          const nextPagination: AdminUsersPagination = {
            page:
              typeof data.pagination?.page === 'number'
                ? data.pagination.page
                : query.page,
            limit:
              typeof data.pagination?.limit === 'number'
                ? data.pagination.limit
                : query.limit,
            totalCount:
              typeof data.pagination?.totalCount === 'number'
                ? data.pagination.totalCount
                : data.users.length,
            totalPages:
              typeof data.pagination?.totalPages === 'number'
                ? data.pagination.totalPages
                : 0,
          };

          // Clamp page automatically if records were removed or out-of-range page requested
          if (nextPagination.totalPages > 0 && query.page > nextPagination.totalPages) {
            setQuery((prev) =>
              prev.page > nextPagination.totalPages
                ? { ...prev, page: nextPagination.totalPages }
                : prev
            );
            return;
          }

          setUsers(data.users as AdminUserRow[]);
          setPagination(nextPagination);
          if (isValidAdminUsersSummary(data.summary)) {
            setSummary(data.summary);
          }
          setSyncGeneration((gen) => gen + 1);
          setError('');
        } else {
          setError(data.message || data.error || 'Failed to fetch users data');
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return;
        }
        if (mountedRef.current && tracker.isCurrent(req.seq, req.controller)) {
          setError('Network error while loading users. Please try again.');
        }
      } finally {
        tracker.finish(req.controller);
        if (mountedRef.current && tracker.isCurrent(req.seq, req.controller)) {
          setInitialLoading(false);
          setIsFetching(false);
        }
      }
    };

    void runFetch('query');

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      void runFetch('poll');
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void runFetch('poll');
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [query, refreshNonce, tracker]);

  const handleRefresh = () => {
    setError('');
    setIsFetching(true);
    setRefreshNonce((prev) => prev + 1);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setQuery((prev) => {
      if (prev.search === trimmed && prev.page === 1) return prev;
      setIsFetching(true);
      return { ...prev, search: trimmed, page: 1 };
    });
  };

  const handleLoginStatusChange = (loginStatus: UserLoginStatusFilter) => {
    setIsFetching(true);
    setQuery((prev) => ({ ...prev, loginStatus, page: 1 }));
  };

  const handleVerifiedChange = (verified: UserVerifiedFilter) => {
    setIsFetching(true);
    setQuery((prev) => ({ ...prev, verified, page: 1 }));
  };

  const handleLimitChange = (limit: number) => {
    setIsFetching(true);
    setQuery((prev) => ({ ...prev, limit, page: 1 }));
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setIsFetching(true);
    setQuery(DEFAULT_ADMIN_USERS_QUERY);
  };

  const hasActiveFilters =
    Boolean(query.search) ||
    query.loginStatus !== 'all' ||
    query.verified !== 'all';

  const startIndex =
    pagination.totalCount === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endIndex = Math.min(pagination.totalCount, startIndex + users.length - 1);
  const displayTotalPages = Math.max(1, pagination.totalPages);

  if (initialLoading) {
    return (
      <AdminShell pageTitle="Users">
        <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
          <AdminPageHeader
            title="Registered Users"
            subtitle="Search, filter, and browse all user accounts across the platform."
          />
          <div className="px-5 py-14 md:px-8">
            <div className="rounded-xl border border-[#4a1a11]/15 bg-white p-10 text-center shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <Loader2 className="w-8 h-8 animate-spin text-[#541b0c] mx-auto mb-3" />
              <p className="text-[#494949] text-sm font-medium">Loading registered users...</p>
            </div>
          </div>
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell pageTitle="Users">
      <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
        <AdminPageHeader
          title="Registered Users"
          subtitle="Search, filter, and browse all user accounts across the platform."
          actions={
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isFetching}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#541b0c] text-white text-xs font-medium rounded-lg hover:bg-[#38150e] disabled:opacity-60 transition shrink-0 shadow-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          }
        />

        <div className="px-5 py-6 md:px-8 space-y-5">
          {error && (
            <div
              role="alert"
              className="p-4 bg-red-50 border border-red-300 rounded-xl text-red-800 flex items-center justify-between gap-4"
            >
              <span className="text-sm font-medium">{error}</span>
              <button
                type="button"
                onClick={handleRefresh}
                className="px-4 py-1.5 bg-[#541b0c] text-white text-xs font-medium rounded-lg hover:bg-[#38150e] transition shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* Collection-wide Summary KPIs (Global totals across all registered users) */}
          <section aria-label="Global user totals">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
              <div className="bg-white rounded-xl border border-[#4a1a11]/15 p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                <div className="flex items-center justify-between text-xs font-medium text-[#494949]">
                  <span>Total Users</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#f6cf92]/55 text-[#541b0c]">
                    <UsersIcon className="w-3.5 h-3.5" />
                  </span>
                </div>
                <p className="text-2xl font-bold text-[#2c2c2c] mt-1.5">
                  {summary.totalUsers}
                </p>
              </div>

              <div className="bg-white rounded-xl border border-[#4a1a11]/15 p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                <div className="flex items-center justify-between text-xs font-medium text-[#494949]">
                  <span>Logged In</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
                    <LogIn className="w-3.5 h-3.5" />
                  </span>
                </div>
                <p className="text-2xl font-bold text-emerald-800 mt-1.5">
                  {summary.loggedInUsers}
                </p>
              </div>

              <div className="bg-white rounded-xl border border-[#4a1a11]/15 p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                <div className="flex items-center justify-between text-xs font-medium text-[#494949]">
                  <span>Logged Out</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gray-100 text-gray-600">
                    <LogOut className="w-3.5 h-3.5" />
                  </span>
                </div>
                <p className="text-2xl font-bold text-[#2c2c2c] mt-1.5">
                  {summary.loggedOutUsers}
                </p>
              </div>

              <div className="bg-white rounded-xl border border-[#4a1a11]/15 p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                <div className="flex items-center justify-between text-xs font-medium text-[#494949]">
                  <span>Verified</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                    <CheckCircle className="w-3.5 h-3.5" />
                  </span>
                </div>
                <p className="text-2xl font-bold text-blue-800 mt-1.5">
                  {summary.verifiedUsers}
                </p>
              </div>

              <div className="bg-white rounded-xl border border-[#4a1a11]/15 p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                <div className="flex items-center justify-between text-xs font-medium text-[#494949]">
                  <span>Unverified</span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                    <XCircle className="w-3.5 h-3.5" />
                  </span>
                </div>
                <p className="text-2xl font-bold text-amber-800 mt-1.5">
                  {summary.unverifiedUsers}
                </p>
              </div>
            </div>
          </section>

          {/* Search & Server-Side Filters */}
          <section
            aria-label="Search and filter users"
            className="bg-white rounded-xl border border-[#4a1a11]/15 p-4 sm:p-5 shadow-[0_2px_8px_rgba(74,26,17,0.06)] space-y-4"
          >
            <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#494949] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchInput}
                  maxLength={MAX_ADMIN_USERS_SEARCH_LENGTH}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by first name, last name, or email..."
                  aria-label="Search users by name or email"
                  className="w-full pl-9 pr-4 py-2 border border-[#4a1a11]/20 rounded-lg text-sm text-[#2c2c2c] bg-white focus:outline-none focus:border-[#541b0c] focus:ring-2 focus:ring-[#541b0c]/15"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#541b0c] text-white text-sm font-medium rounded-lg hover:bg-[#38150e] transition"
                >
                  Search
                </button>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  disabled={!hasActiveFilters && searchInput === '' && query.limit === 50 && query.page === 1}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#4a1a11]/20 text-[#4a1a11] text-sm font-medium rounded-lg hover:bg-[#fdf3e3] disabled:opacity-50 transition"
                >
                  <RotateCcw className="w-4 h-4" />
                  Clear Filters
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="users-login-filter"
                  className="block text-xs font-semibold uppercase tracking-wide text-[#494949] mb-1"
                >
                  Login Status
                </label>
                <select
                  id="users-login-filter"
                  value={query.loginStatus}
                  onChange={(e) =>
                    handleLoginStatusChange(e.target.value as UserLoginStatusFilter)
                  }
                  className="w-full px-3 py-2 border border-[#4a1a11]/20 rounded-lg text-sm text-[#2c2c2c] bg-white focus:outline-none focus:border-[#541b0c] focus:ring-2 focus:ring-[#541b0c]/15"
                >
                  <option value="all">All Users</option>
                  <option value="loggedIn">Logged In</option>
                  <option value="loggedOut">Logged Out</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="users-verified-filter"
                  className="block text-xs font-semibold uppercase tracking-wide text-[#494949] mb-1"
                >
                  Verification
                </label>
                <select
                  id="users-verified-filter"
                  value={query.verified}
                  onChange={(e) =>
                    handleVerifiedChange(e.target.value as UserVerifiedFilter)
                  }
                  className="w-full px-3 py-2 border border-[#4a1a11]/20 rounded-lg text-sm text-[#2c2c2c] bg-white focus:outline-none focus:border-[#541b0c] focus:ring-2 focus:ring-[#541b0c]/15"
                >
                  <option value="all">All</option>
                  <option value="verified">Verified</option>
                  <option value="unverified">Unverified</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="users-page-size"
                  className="block text-xs font-semibold uppercase tracking-wide text-[#494949] mb-1"
                >
                  Rows Per Page
                </label>
                <select
                  id="users-page-size"
                  value={query.limit}
                  onChange={(e) => handleLimitChange(Number(e.target.value))}
                  className="w-full px-3 py-2 border border-[#4a1a11]/20 rounded-lg text-sm text-[#2c2c2c] bg-white focus:outline-none focus:border-[#541b0c] focus:ring-2 focus:ring-[#541b0c]/15"
                >
                  {ADMIN_USER_PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size} per page
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Distinct Filtered Match Count vs Collection Total */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#4a1a11]/10 text-sm text-[#494949]">
              <span>
                {pagination.totalCount > 0 ? (
                  <>
                    Showing <strong className="text-[#2c2c2c]">{startIndex}–{endIndex}</strong>{' '}
                    of <strong className="text-[#2c2c2c]">{pagination.totalCount}</strong>{' '}
                    {hasActiveFilters ? 'matching users' : 'registered users'}
                    {hasActiveFilters && (
                      <span className="ml-1">
                        (out of <strong className="text-[#2c2c2c]">{summary.totalUsers}</strong>{' '}
                        total registered)
                      </span>
                    )}
                  </>
                ) : hasActiveFilters ? (
                  <>
                    No users match the current search and filters (out of{' '}
                    <strong className="text-[#2c2c2c]">{summary.totalUsers}</strong> total
                    registered)
                  </>
                ) : (
                  'No registered users found'
                )}
              </span>

              {isFetching && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#541b0c]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Updating...
                </span>
              )}
            </div>
          </section>

          {/* Users Table */}
          <div className="bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#fdf3e3] border-b border-[#4a1a11]/15">
                  <tr>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      User
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Account Type
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Email
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Activity
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Login Status
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Active Sessions
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Verification
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Last Activity
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider">
                      Registered
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold text-[#4a1a11] uppercase tracking-wider text-right">
                      Details
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#4a1a11]/10">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-6 py-12 text-center">
                        <p className="text-[#2c2c2c] font-medium mb-2">
                          {hasActiveFilters
                            ? 'No users match your current search or filters.'
                            : 'No registered users found.'}
                        </p>
                        {hasActiveFilters && (
                          <button
                            type="button"
                            onClick={handleResetFilters}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm bg-[#541b0c] text-white rounded-lg hover:bg-[#38150e] transition"
                          >
                            <RotateCcw className="w-4 h-4" />
                            Reset Filters
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    users.map((user) => (
                      <tr
                        key={user.id}
                        className="hover:bg-[#fdf5e9]/75 transition-colors"
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedUser(user)}
                            className="flex items-center gap-3 text-left group"
                          >
                            <div className="w-9 h-9 bg-[#f6cf92]/55 border border-[#f6cf92] rounded-full flex items-center justify-center shrink-0">
                              <User className="w-4 h-4 text-[#541b0c]" />
                            </div>
                            <span className="text-sm font-semibold text-[#2c2c2c] group-hover:text-[#541b0c] group-hover:underline">
                              {user.firstName} {user.lastName}
                            </span>
                          </button>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <AccountTypeBadge accountType={user.accountType} />
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-2 text-sm text-[#494949]">
                            <Mail className="w-4 h-4 text-[#541b0c]/65 shrink-0" />
                            <span>{user.email}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {user.actionType === 'signup' ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">
                              <User className="w-3.5 h-3.5" />
                              Signup
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800">
                              <LogIn className="w-3.5 h-3.5" />
                              Login
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {user.currentlyLoggedIn ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                              <LogIn className="w-3.5 h-3.5" />
                              Logged In
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-800">
                              <LogOut className="w-3.5 h-3.5" />
                              Logged Out
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#fdf3e3] text-[#541b0c] border border-[#f6cf92]">
                            {user.activeSessionCount}{' '}
                            {user.activeSessionCount === 1 ? 'session' : 'sessions'}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {user.isVerified ? (
                            <div className="flex flex-col">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700">
                                <CheckCircle className="w-4 h-4 shrink-0" />
                                Verified
                              </span>
                              {user.verifiedAt && (
                                <span className="text-[11px] text-[#494949] mt-0.5">
                                  {new Date(user.verifiedAt).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
                                <XCircle className="w-4 h-4 shrink-0" />
                                Unverified
                              </span>
                              {user.verificationPending && (
                                <span className="text-[11px] text-[#494949] mt-0.5">
                                  Pending email link
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-[#494949]">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-4 h-4 shrink-0 text-[#541b0c]/65" />
                            <span>{new Date(user.actionTimestamp).toLocaleString()}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs text-[#494949]">
                          {new Date(user.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedUser(user)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md border border-[#4a1a11]/25 text-[#541b0c] bg-[#fdf5e9] hover:bg-[#541b0c] hover:text-white transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-[#fdf3e3] border-t border-[#4a1a11]/15">
              <div className="text-sm text-[#494949]">
                Page <strong className="text-[#2c2c2c]">{pagination.page}</strong> of{' '}
                <strong className="text-[#2c2c2c]">{displayTotalPages}</strong>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsFetching(true);
                    setQuery((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }));
                  }}
                  disabled={pagination.page <= 1 || isFetching}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium rounded-lg border border-[#4a1a11]/20 bg-white text-[#2c2c2c] hover:bg-[#f6cf92]/35 disabled:opacity-50 disabled:cursor-not-allowed transition"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsFetching(true);
                    setQuery((prev) => ({
                      ...prev,
                      page:
                        pagination.totalPages > 0
                          ? Math.min(pagination.totalPages, prev.page + 1)
                          : prev.page + 1,
                    }));
                  }}
                  disabled={
                    pagination.totalPages === 0 ||
                    pagination.page >= pagination.totalPages ||
                    isFetching
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-sm font-medium rounded-lg border border-[#4a1a11]/20 bg-white text-[#2c2c2c] hover:bg-[#f6cf92]/35 disabled:opacity-50 disabled:cursor-not-allowed transition"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <UserDetailsModal
        userId={selectedUser?.id ?? null}
        previewUser={selectedUser}
        refreshSignal={syncGeneration}
        onClose={() => setSelectedUser(null)}
      />
    </AdminShell>
  );
}
