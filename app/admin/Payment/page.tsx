"use client";
import { useCallback, useEffect, useState } from "react";
import { CreditCard, RefreshCw } from "lucide-react";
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
  status: string;
  createdAt: string;
}

export default function PaymentPage() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setError("");
    setRefreshToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    let active = true;

    const loadPayments = async () => {
      try {
        const res = await fetch("/api/razorpay/Payments", {
          credentials: "include",
          headers: apiClient.getAuthHeaders(),
        });
        if (!active) return;
        if (res.status === 401 || res.status === 403) {
          setPayments([]);
          setError("Unauthorized: Administrator access is required to view payments.");
          return;
        }
        if (!res.ok) {
          setPayments([]);
          setError("Failed to load payments. Please try again.");
          return;
        }
        const data = await res.json();
        if (!active) return;
        if (data.success && Array.isArray(data.payments)) {
          setPayments(data.payments);
          setError("");
        } else {
          setPayments([]);
          setError(data.message || "Failed to load payments.");
        }
      } catch (err) {
        console.error(err);
        if (active) {
          setError("Network error while loading payments. Please try again.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadPayments();
    return () => {
      active = false;
    };
  }, [refreshToken]);

  if (loading) {
    return (
      <AdminShell pageTitle="Payments">
        <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
          <AdminPageHeader
            title="Payments"
            subtitle="Review verified Razorpay transactions and payment statuses."
          />
          <div className="px-5 py-10 md:px-8">
            <div className="rounded-xl border border-[#4a1a11]/15 bg-white p-8 text-center text-sm font-medium text-[#494949] shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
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
          subtitle="Review verified Razorpay transactions and payment statuses."
          actions={
            <button
              type="button"
              onClick={handleRefresh}
              className="inline-flex items-center gap-2 rounded-lg bg-[#541b0c] px-4 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-[#38150e]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
          }
        />

        <div className="px-5 py-6 md:px-8">
          {error ? (
            <div className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700">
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
              <p className="text-sm font-semibold text-[#2c2c2c]">No payments found</p>
              <p className="mt-1 text-xs text-[#494949]">
                Recorded transactions will appear here once payments are completed.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#4a1a11]/15 bg-white shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left">
                  <thead className="border-b border-[#4a1a11]/15 bg-[#fdf3e3] text-[#4a1a11]">
                    <tr>
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Order ID</th>
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Payment ID</th>
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Amount</th>
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">User</th>
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Status</th>
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#4a1a11]/10">
                    {payments.map((p) => (
                      <tr key={p._id} className="transition-colors hover:bg-[#fdf5e9]/75">
                        <td className="px-4 py-3 text-sm font-medium text-[#2c2c2c] whitespace-nowrap">{p.orderId}</td>
                        <td className="px-4 py-3 text-sm text-[#494949] whitespace-nowrap">{p.paymentId}</td>
                        <td className="px-4 py-3 text-sm font-semibold text-[#2c2c2c] whitespace-nowrap">
                          ₹{p.amount.toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-3 text-sm whitespace-nowrap">
                          <div className="font-medium text-[#2c2c2c]">{p.userName}</div>
                          <div className="text-xs text-[#494949]">{p.userEmail}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                              p.status === "SUCCESS"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-red-200 bg-red-50 text-red-700"
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#494949] whitespace-nowrap">
                          {new Date(p.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
