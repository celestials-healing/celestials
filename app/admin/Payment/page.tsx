"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { apiClient } from "@/lib/api-client";
import AdminShell from "../_components/AdminShell";
import AdminPageHeader from "../_components/AdminPageHeader";

interface Payment {
  _id: string;
  orderId: string;
  paymentId: string;
  amount: number;
  userEmail: string;
  userName: string;
  itemType?: string;
  itemId?: string;
  itemName?: string;
  status: string;
  isNew?: boolean;
  createdAt: string;
}

interface PaginationState {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

type StatusFilter = "all" | "SUCCESS" | "FAILED";

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;
const SEARCH_DEBOUNCE_MS = 300;

export default function PaymentPage() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [pagination, setPagination] = useState<PaginationState>({
    page: 1,
    limit: 50,
    totalCount: 0,
    totalPages: 0,
  });
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<number>(50);

  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState("");
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [loadedMeta, setLoadedMeta] = useState<{
    serverTime: string | null;
    unseenCount: number;
  }>({ serverTime: null, unseenCount: 0 });

  const controllerRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const markedSeenIdsRef = useRef<Set<string>>(new Set());
  const markedSnapshotRef = useRef<string | null>(null);

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setSearchQuery((prev) => {
        if (prev === trimmed) return prev;
        setPage(1);
        return trimmed;
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const handleRefresh = useCallback(() => {
    setError("");
    setRefreshToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current?.abort();
    controllerRef.current = controller;
    const seq = ++seqRef.current;

    const loadPayments = async () => {
      setIsFetching(true);
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(limit),
        });
        if (searchQuery) {
          params.set("search", searchQuery);
        }
        if (statusFilter !== "all") {
          params.set("status", statusFilter);
        }

        const res = await fetch(`/api/razorpay/Payments?${params.toString()}`, {
          credentials: "include",
          headers: apiClient.getAuthHeaders(),
          cache: "no-store",
          signal: controller.signal,
        });
        if (seq !== seqRef.current || controller.signal.aborted) return;

        if (res.status === 401 || res.status === 403) {
          setPayments([]);
          setPagination({ page: 1, limit, totalCount: 0, totalPages: 0 });
          setError("Unauthorized: Administrator access is required to view payments.");
          return;
        }
        const data = await res.json();
        if (seq !== seqRef.current || controller.signal.aborted) return;

        if (res.ok && data.success && Array.isArray(data.payments)) {
          setPayments(data.payments);
          setLoadedMeta({
            serverTime: typeof data.serverTime === "string" ? data.serverTime : null,
            unseenCount: typeof data.unseenCount === "number" ? data.unseenCount : 0,
          });
          if (data.pagination) {
            setPagination({
              page: Number(data.pagination.page) || page,
              limit: Number(data.pagination.limit) || limit,
              totalCount: Number(data.pagination.totalCount) || 0,
              totalPages: Number(data.pagination.totalPages) || 0,
            });
          }
          setError("");
        } else {
          setPayments([]);
          setError(data.message || "Failed to load payments. Please try again.");
        }
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (seq !== seqRef.current) return;
        setError("Network error while loading payments. Please try again.");
      } finally {
        if (seq === seqRef.current && !controller.signal.aborted) {
          setInitialLoading(false);
          setIsFetching(false);
        }
      }
    };

    void loadPayments();
    return () => {
      controller.abort();
    };
  }, [page, limit, searchQuery, statusFilter, refreshToken]);

  useEffect(() => {
    if (isFetching || error) return;

    const unseenIds = payments
      .filter((p) => p.isNew === true && !markedSeenIdsRef.current.has(p._id))
      .map((p) => p._id);

    const isUnfiltered = !searchQuery && statusFilter === "all";
    const snapshotKey =
      isUnfiltered && loadedMeta.serverTime && loadedMeta.unseenCount > 0
        ? loadedMeta.serverTime
        : null;
    const shouldMarkSnapshot =
      Boolean(snapshotKey) && markedSnapshotRef.current !== snapshotKey;

    if (unseenIds.length === 0 && !shouldMarkSnapshot) return;

    for (const id of unseenIds) {
      markedSeenIdsRef.current.add(id);
    }
    if (shouldMarkSnapshot && snapshotKey) {
      markedSnapshotRef.current = snapshotKey;
    }

    const markVisibleAsSeen = async () => {
      try {
        const res = await fetch("/api/razorpay/Payments/unread", {
          method: "POST",
          credentials: "include",
          headers: apiClient.getAuthHeaders(true),
          body: JSON.stringify({
            ...(unseenIds.length > 0 ? { seenIds: unseenIds } : {}),
            ...(shouldMarkSnapshot && snapshotKey ? { markAllBefore: snapshotKey } : {}),
          }),
        });
        if (!res.ok) {
          for (const id of unseenIds) {
            markedSeenIdsRef.current.delete(id);
          }
          if (shouldMarkSnapshot) {
            markedSnapshotRef.current = null;
          }
          return;
        }
        const data = await res.json().catch(() => null);
        if (data?.success && typeof data.unseenCount === "number") {
          window.dispatchEvent(
            new CustomEvent("celestials:payments-unseen-updated", {
              detail: { unseenCount: data.unseenCount },
            })
          );
        }
      } catch {
        for (const id of unseenIds) {
          markedSeenIdsRef.current.delete(id);
        }
        if (shouldMarkSnapshot) {
          markedSnapshotRef.current = null;
        }
      }
    };

    void markVisibleAsSeen();
  }, [payments, isFetching, error, searchQuery, statusFilter, loadedMeta]);

  const handleReconcilePending = async () => {
    if (reconcileBusy) return;
    setReconcileBusy(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/razorpay/reconcile", {
        method: "POST",
        credentials: "include",
        headers: apiClient.getAuthHeaders(true),
        body: JSON.stringify({ limit: 25 }),
      });

      const data = await res.json().catch(() => null);
      if (res.status === 401 || res.status === 403) {
        setFeedback({
          type: "error",
          message: "Unauthorized: Administrator permissions are required to reconcile payments.",
        });
        return;
      }
      if (res.status === 429) {
        setFeedback({
          type: "error",
          message: data?.message || "Too many reconciliation requests. Please wait and retry.",
        });
        return;
      }
      if (!res.ok || !data?.success || !data.summary) {
        setFeedback({
          type: "error",
          message: data?.message || "Failed to reconcile pending orders.",
        });
        return;
      }

      const s = data.summary as {
        ordersInspected: number;
        recovered: number;
        alreadyPaid: number;
        pendingOrFailed: number;
        errors: number;
      };
      setFeedback({
        type: "success",
        message: `Reconciliation complete: inspected ${s.ordersInspected} pending order(s) — ${s.recovered} recovered, ${s.alreadyPaid} already settled, ${s.pendingOrFailed} still pending/failed${s.errors > 0 ? `, ${s.errors} error(s)` : ""}.`,
      });
      handleRefresh();
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while reconciling pending orders. Please try again.",
      });
    } finally {
      setReconcileBusy(false);
    }
  };

  const hasActiveFilters = Boolean(searchQuery || statusFilter !== "all");
  const startIndex =
    pagination.totalCount > 0 ? (pagination.page - 1) * pagination.limit + 1 : 0;
  const endIndex = Math.min(
    pagination.page * pagination.limit,
    pagination.totalCount
  );

  if (initialLoading) {
    return (
      <AdminShell pageTitle="Payments">
        <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
          <AdminPageHeader
            title="Payments"
            subtitle="Review verified Razorpay transactions and payment statuses."
          />
          <div className="px-5 py-10 md:px-8">
            <div className="flex items-center justify-center rounded-xl border border-[#4a1a11]/15 bg-white p-8 text-center text-sm font-medium text-[#494949] shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <Loader2 className="mr-2.5 h-5 w-5 animate-spin text-[#541b0c]" aria-hidden="true" />
              Loading payments...
            </div>
          </div>
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell pageTitle="Payments">
      <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
        <AdminPageHeader
          title="Payments"
          subtitle="Review verified Razorpay transactions and reconcile pending orders."
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleReconcilePending}
                disabled={reconcileBusy || isFetching}
                className="inline-flex items-center gap-2 rounded-lg border border-[#4a1a11]/25 bg-white px-3.5 py-2 text-xs font-medium text-[#4a1a11] shadow-xs transition hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {reconcileBusy ? "Reconciling..." : "Reconcile Pending Orders"}
                </span>
              </button>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={isFetching || reconcileBusy}
                className="inline-flex items-center gap-2 rounded-lg bg-[#541b0c] px-4 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-[#38150e] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </div>
          }
        />

        <div className="space-y-5 px-5 py-6 md:px-8">
          {/* Search & Filter Bar */}
          <div className="flex flex-col gap-3 rounded-xl border border-[#4a1a11]/15 bg-white p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)] md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#494949]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                maxLength={100}
                placeholder="Search by order ID, payment ID, name, email, or service..."
                aria-label="Search payments"
                className="w-full rounded-lg border border-[#4a1a11]/20 bg-white py-2 pl-9 pr-9 text-sm text-[#2c2c2c] placeholder:text-[#494949]/70 focus:border-[#541b0c] focus:outline-none focus:ring-2 focus:ring-[#541b0c]/15"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setSearchQuery("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#494949] hover:bg-gray-100 hover:text-[#2c2c2c]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setPage(1);
                }}
                aria-label="Filter by payment status"
                className="rounded-lg border border-[#4a1a11]/20 bg-white px-3 py-2 text-sm text-[#2c2c2c] focus:border-[#541b0c] focus:outline-none focus:ring-2 focus:ring-[#541b0c]/15"
              >
                <option value="all">All Statuses</option>
                <option value="SUCCESS">Success Only</option>
                <option value="FAILED">Failed Only</option>
              </select>

              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Payments per page"
                className="rounded-lg border border-[#4a1a11]/20 bg-white px-3 py-2 text-sm text-[#2c2c2c] focus:border-[#541b0c] focus:outline-none focus:ring-2 focus:ring-[#541b0c]/15"
              >
                {PAGE_SIZE_OPTIONS.map((size) => (
                  <option key={size} value={size}>
                    {size} per page
                  </option>
                ))}
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setSearchQuery("");
                    setStatusFilter("all");
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#4a1a11]/20 px-3 py-2 text-xs font-semibold text-[#4a1a11] hover:bg-[#fdf3e3]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>
          </div>

          {feedback && (
            <div
              role={feedback.type === "error" ? "alert" : "status"}
              className={`flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                feedback.type === "error"
                  ? "border-red-300 bg-red-50 text-red-800"
                  : "border-emerald-300 bg-emerald-50 text-emerald-800"
              }`}
            >
              <span>{feedback.message}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="shrink-0 text-xs font-bold underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {error ? (
            <div
              role="alert"
              className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={handleRefresh}
                className="shrink-0 rounded-lg bg-[#541b0c] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#38150e]"
              >
                Retry
              </button>
            </div>
          ) : payments.length === 0 ? (
            <div className="rounded-xl border border-[#4a1a11]/15 bg-white p-10 text-center shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 text-[#541b0c]">
                <CreditCard className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-[#2c2c2c]">
                {hasActiveFilters ? "No matching payments found" : "No payments found"}
              </p>
              <p className="mt-1 text-xs text-[#494949]">
                {hasActiveFilters
                  ? "Try clearing your search query or changing the status filter."
                  : "Recorded transactions will appear here once payments are completed."}
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-hidden rounded-xl border border-[#4a1a11]/15 bg-white shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[920px] text-left">
                    <thead className="border-b border-[#4a1a11]/15 bg-[#fdf3e3] text-[#4a1a11]">
                      <tr>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Order ID</th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Payment ID</th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Amount</th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">User</th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Item</th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Service Name</th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Status</th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#4a1a11]/10">
                      {payments.map((p) => (
                        <tr key={p._id} className="transition-colors hover:bg-[#fdf5e9]/75">
                          <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-[#2c2c2c]">
                            <div className="flex items-center gap-2">
                              <span>{p.orderId}</span>
                              {p.isNew && (
                                <span className="inline-flex items-center rounded-full border border-[#cf985c] bg-[#f6cf92]/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#541b0c]">
                                  New
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-sm text-[#494949]">{p.paymentId}</td>
                          <td className="whitespace-nowrap px-4 py-3 text-sm font-semibold text-[#2c2c2c]">
                            ₹{p.amount.toLocaleString("en-IN")}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-sm">
                            <div className="font-medium text-[#2c2c2c]">{p.userName}</div>
                            <div className="text-xs text-[#494949]">{p.userEmail}</div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-[#494949]">
                            {p.itemType ? (
                              <span className="capitalize">{p.itemType.replace("-", " ")}</span>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3 text-sm font-medium text-[#2c2c2c]">
                            {p.itemName || "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                p.status === "SUCCESS"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                  : p.status === "FAILED"
                                    ? "border-red-200 bg-red-50 text-red-700"
                                    : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-[#494949]">
                            {new Date(p.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Pagination Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#4a1a11]/15 bg-white px-4 py-3 text-sm text-[#494949] shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                <span>
                  Showing <strong className="text-[#2c2c2c]">{startIndex}–{endIndex}</strong> of{" "}
                  <strong className="text-[#2c2c2c]">{pagination.totalCount}</strong> payment(s)
                  {pagination.totalPages > 1 && (
                    <span className="ml-1">
                      (Page <strong className="text-[#2c2c2c]">{pagination.page}</strong> of{" "}
                      <strong className="text-[#2c2c2c]">{pagination.totalPages}</strong>)
                    </span>
                  )}
                </span>

                {pagination.totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={pagination.page <= 1 || isFetching}
                      onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#4a1a11]/20 px-3 py-1.5 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={pagination.page >= pagination.totalPages || isFetching}
                      onClick={() =>
                        setPage((prev) => Math.min(pagination.totalPages, prev + 1))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#4a1a11]/20 px-3 py-1.5 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Next
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
