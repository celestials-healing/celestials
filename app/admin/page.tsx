"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import SalesAreaChart from "./salechart";
import {
  CalendarIcon,
  ClipboardDocumentListIcon,
} from "@heroicons/react/24/outline";
import { apiClient } from "@/lib/api-client";
import {
  isValidAdminAnalytics,
  type AdminPaymentAnalytics,
} from "@/lib/admin-analytics-shared";
import AdminShell from "./_components/AdminShell";
import AdminPageHeader from "./_components/AdminPageHeader";
import {
  formatAdminDisplayName,
  useAdminIdentity,
} from "./_components/AdminIdentityContext";

const emptySubscribe = () => () => {};
const SSR_CLIENT_META = { dateStr: "", greeting: "Welcome" };
let cachedClientMeta: { dateStr: string; greeting: string } | null = null;

function getClientHeaderSnapshot(): { dateStr: string; greeting: string } {
  if (!cachedClientMeta) {
    const now = new Date();
    const hour = now.getHours();
    const greeting =
      hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    cachedClientMeta = {
      dateStr: now.toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      }),
      greeting,
    };
  }
  return cachedClientMeta;
}

const Analytics: React.FC = () => {
  const admin = useAdminIdentity();
  const displayName = formatAdminDisplayName(admin);
  const { dateStr: currentDate, greeting } = useSyncExternalStore(
    emptySubscribe,
    getClientHeaderSnapshot,
    () => SSR_CLIENT_META
  );

  const [analytics, setAnalytics] = useState<AdminPaymentAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);

  const handleRetry = () => {
    setLoading(true);
    setError("");
    setRefreshToken((prev) => prev + 1);
  };

  useEffect(() => {
    let active = true;

    const loadAnalytics = async () => {
      try {
        const res = await fetch("/api/admin/analytics", {
          credentials: "include",
          headers: apiClient.getAuthHeaders(),
          cache: "no-store",
        });
        if (!active) return;

        if (res.status === 401 || res.status === 403) {
          setAnalytics(null);
          setError("Unauthorized: Administrator access is required to view payment analytics.");
          return;
        }
        if (!res.ok) {
          setAnalytics(null);
          setError("Failed to load payment analytics. Please try again.");
          return;
        }

        const data = await res.json();
        if (!active) return;

        if (data.success && isValidAdminAnalytics(data.analytics)) {
          setAnalytics(data.analytics);
          setError("");
        } else {
          setAnalytics(null);
          setError(data.message || "Failed to load payment analytics.");
        }
      } catch (err) {
        console.error("Error fetching payment analytics:", err);
        if (active) {
          setError("Network error while loading analytics. Please try again.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadAnalytics();
    return () => {
      active = false;
    };
  }, [refreshToken]);

  // ✅ Server-aggregated authoritative analytics across all SUCCESS payments
  const totalOrders = analytics?.totalOrders ?? 0;
  const totalRevenue = analytics?.totalRevenue ?? 0;
  const monthlyRevenue = analytics?.monthlyRevenue ?? [];

  return (
    <AdminShell pageTitle="Dashboard">
      <main className="flex-1 w-full bg-[#fdf5e9] text-[#2c2c2c]">
        {/* Header Banner */}
        <AdminPageHeader
          title={
            displayName ? `${greeting}, ${displayName}` : `${greeting}, Administrator`
          }
          subtitle="Here's the latest from your store today!"
          actions={
            currentDate ? (
              <div className="inline-flex items-center gap-2 rounded-lg bg-[#541b0c] px-3.5 py-2 text-xs font-medium text-white shadow-xs">
                <CalendarIcon className="h-4 w-4 shrink-0 text-[#f6cf92]" aria-hidden="true" />
                <span>{currentDate}</span>
              </div>
            ) : undefined
          }
        />

        {/* Dashboard Content */}
        <div className="px-5 pt-4 pb-8 md:px-8">
          <div className="mb-5 border-b border-[#4a1a11]/15 overflow-x-auto">
            <div className="flex whitespace-nowrap">
              <button
                type="button"
                className="-mb-px border-b-[3px] border-[#541b0c] px-3 pb-2.5 text-sm font-semibold text-[#2c2c2c]"
              >
                General
              </button>
            </div>
          </div>

          {error && (
            <div className="mb-5 flex items-center justify-between gap-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
              <span>{error}</span>
              <button
                type="button"
                onClick={handleRetry}
                className="shrink-0 rounded-md bg-[#541b0c] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#38150e]"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <p className="py-8 text-center text-sm text-[#494949]">Loading analytics...</p>
          ) : (
            <>
              {/* Stats Cards */}
              <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
                <div className="flex min-h-[104px] items-center justify-between gap-4 rounded-xl border border-[#4a1a11]/15 bg-white px-5 py-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                  <div className="flex min-w-0 items-center gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 text-[#541b0c]">
                      <ClipboardDocumentListIcon className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#494949]">
                        Orders
                      </div>
                      <div className="mt-0.5 text-2xl font-bold leading-tight text-[#2c2c2c] sm:text-3xl">
                        {totalOrders}
                      </div>
                    </div>
                  </div>
                  <svg
                    viewBox="0 0 48 36"
                    className="hidden h-9 w-12 shrink-0 text-[#f6cf92] sm:block"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 28 L16 17 L25 22 L42 7"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M34 7 H42 V15"
                      stroke="currentColor"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>

                <div className="flex min-h-[104px] items-center justify-between gap-4 rounded-xl border border-[#4a1a11]/15 bg-white px-5 py-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                  <div className="flex min-w-0 items-center gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 text-[#541b0c]">
                      <span className="text-2xl font-bold leading-none" aria-hidden="true">
                        ₹
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#494949]">
                        Est. revenue
                      </div>
                      <div className="mt-0.5 text-2xl font-bold leading-tight text-[#2c2c2c] sm:text-3xl">
                        ₹{totalRevenue.toLocaleString("en-IN")}
                      </div>
                    </div>
                  </div>
                  <svg
                    viewBox="0 0 48 36"
                    className="hidden h-9 w-12 shrink-0 text-[#f6cf92]/75 sm:block"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="6" y="23" width="6" height="9" rx="1.5" />
                    <rect x="16" y="17" width="6" height="15" rx="1.5" />
                    <rect x="26" y="11" width="6" height="21" rx="1.5" />
                    <rect x="36" y="4" width="6" height="28" rx="1.5" />
                  </svg>
                </div>
              </div>

              {/* Chart */}
              <SalesAreaChart data={monthlyRevenue} />
            </>
          )}
        </div>
      </main>
    </AdminShell>
  );
};

export default Analytics;
