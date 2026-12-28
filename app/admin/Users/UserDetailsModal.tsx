'use client';

import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle,
  Clock,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import type { AdminUserDetail, AdminUserRow } from '@/lib/admin-users-shared';
import FormModal from '../_components/FormModal';

interface UserDetailsModalProps {
  userId: string | null;
  previewUser?: AdminUserRow | null;
  refreshSignal?: number;
  onClose: () => void;
}

export function AccountTypeBadge({ accountType }: { accountType: AdminUserRow['accountType'] }) {
  if (accountType === 'Admin') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#541b0c] text-white">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
        Admin
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#f6cf92]/60 text-[#4a1a11] border border-[#4a1a11]/20">
      <UserIcon className="w-3.5 h-3.5 shrink-0" />
      Customer
    </span>
  );
}

export default function UserDetailsModal({
  userId,
  previewUser,
  refreshSignal = 0,
  onClose,
}: UserDetailsModalProps) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!userId) {
      return;
    }

    const controller = new AbortController();
    let active = true;

    const loadDetail = async () => {
      try {
        const res = await fetch(`/api/auth/Users/${encodeURIComponent(userId)}`, {
          credentials: 'include',
          headers: apiClient.getAuthHeaders(),
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!active || controller.signal.aborted) return;

        if (res.status === 401 || res.status === 403) {
          setDetail(null);
          setError('Unauthorized: Administrator access is required.');
          return;
        }

        const data = await res.json();
        if (!active || controller.signal.aborted) return;

        if (res.ok && data.success && data.user) {
          setDetail(data.user as AdminUserDetail);
          setError('');
        } else {
          setDetail(null);
          setError(data.message || data.error || 'Failed to load user details.');
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (active) {
          setDetail(null);
          setError('Network error while loading user details.');
        }
      } finally {
        if (active && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    const timer = setTimeout(() => {
      setLoading(true);
      setError('');
      void loadDetail();
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [userId, reloadNonce, refreshSignal]);

  const activeUser = detail && detail.id === userId ? detail : null;
  const headerName = activeUser
    ? `${activeUser.firstName} ${activeUser.lastName}`
    : previewUser
      ? `${previewUser.firstName} ${previewUser.lastName}`
      : 'User Details';

  return (
    <FormModal
      open={Boolean(userId)}
      title={`User Details — ${headerName}`}
      onClose={onClose}
    >
      {loading && !activeUser ? (
        <div className="py-10 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-[#4A1A11] mx-auto mb-2" />
          <p className="text-sm font-medium text-[#4D5557]">Loading user profile and sessions...</p>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="p-4 bg-red-50 border border-red-300 rounded-lg text-red-800 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm font-medium">{error}</span>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="px-3 py-1.5 text-xs font-semibold bg-[#4A1A11] text-white rounded hover:bg-[#32120b] transition"
          >
            Retry
          </button>
        </div>
      ) : activeUser ? (
        <div className="space-y-6">
          {/* Identity & Badges */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-lg bg-[#f6cf92]/30 border border-[#4A1A11]/20">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-[#4A1A11] text-white flex items-center justify-center shrink-0">
                <UserIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-[#4A1A11] break-words">
                  {activeUser.firstName} {activeUser.lastName}
                </h3>
                <div className="flex items-center gap-1.5 text-sm text-[#4D5557] break-all">
                  <Mail className="w-4 h-4 shrink-0 text-[#4A1A11]/70" />
                  <span>{activeUser.email}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <AccountTypeBadge accountType={activeUser.accountType} />
              {activeUser.currentlyLoggedIn ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-100 text-green-800">
                  <LogIn className="w-3.5 h-3.5" />
                  Logged In
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-800">
                  <LogOut className="w-3.5 h-3.5" />
                  Logged Out
                </span>
              )}
            </div>
          </div>

          {/* Account Attributes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg border border-[#4A1A11]/20 bg-white sm:col-span-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#4D5557]">
                Verification Status
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold">
                {activeUser.isVerified ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-green-700">
                      <CheckCircle className="w-4 h-4" />
                      Verified
                    </span>
                    {activeUser.verifiedAt && (
                      <span className="text-xs font-normal text-[#4D5557]">
                        Verified on {new Date(activeUser.verifiedAt).toLocaleString()}
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 text-amber-700">
                      <XCircle className="w-4 h-4" />
                      Unverified
                    </span>
                    {activeUser.verificationPending && (
                      <span className="text-xs font-normal text-[#4D5557]">
                        Awaiting email link verification
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-[#4A1A11]/20 bg-white">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#4D5557]">
                Registration Date
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[#4A1A11]">
                <Calendar className="w-4 h-4 text-[#4A1A11]/70 shrink-0" />
                <span>{new Date(activeUser.createdAt).toLocaleString()}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-[#4A1A11]/20 bg-white">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#4D5557]">
                Last Login
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-[#4A1A11]">
                <Clock className="w-4 h-4 text-[#4A1A11]/70 shrink-0" />
                <span>
                  {activeUser.lastLogin
                    ? new Date(activeUser.lastLogin).toLocaleString()
                    : 'No login recorded'}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-lg border border-[#4A1A11]/20 bg-white sm:col-span-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#4D5557]">
                Last Recorded Action
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#4A1A11]">
                <span className="px-2 py-0.5 rounded bg-[#f6cf92]/60 text-xs font-semibold capitalize">
                  {activeUser.actionType}
                </span>
                <span>{new Date(activeUser.actionTimestamp).toLocaleString()}</span>
              </div>
            </div>
          </div>

          {/* Privacy-Safe Session Visibility */}
          <div className="rounded-lg border border-[#4A1A11]/25 bg-[#f6cf92]/15 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#4A1A11]" />
                <h4 className="text-sm font-bold text-[#4A1A11] uppercase tracking-wide">
                  Active Session Summary
                </h4>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white border border-[#4A1A11]/25 text-[#4A1A11]">
                {activeUser.activeSessionCount}{' '}
                {activeUser.activeSessionCount === 1 ? 'Active Session' : 'Active Sessions'}
              </span>
            </div>

            {activeUser.activeSessions.length === 0 ? (
              <p className="text-sm text-[#4D5557]">
                This user currently has no active non-revoked, unexpired sessions and is logged out.
              </p>
            ) : (
              <div className="space-y-2">
                <div className="text-xs text-[#4D5557] flex flex-wrap gap-x-4 gap-y-1">
                  {activeUser.nextSessionExpiresAt && (
                    <span>
                      Earliest expiry:{' '}
                      <strong className="text-[#4A1A11]">
                        {new Date(activeUser.nextSessionExpiresAt).toLocaleString()}
                      </strong>
                    </span>
                  )}
                  {activeUser.latestSessionExpiresAt && (
                    <span>
                      Latest expiry:{' '}
                      <strong className="text-[#4A1A11]">
                        {new Date(activeUser.latestSessionExpiresAt).toLocaleString()}
                      </strong>
                    </span>
                  )}
                </div>

                <div className="divide-y divide-[#4A1A11]/15 rounded-md border border-[#4A1A11]/20 bg-white">
                  {activeUser.activeSessions.map((session, idx) => (
                    <div
                      key={`${session.createdAt}-${session.expiresAt}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-[#4A1A11]">
                        Session #{idx + 1}
                      </span>
                      <div className="flex flex-wrap items-center gap-3 text-[#4D5557]">
                        <span>Started: {new Date(session.createdAt).toLocaleString()}</span>
                        <span>Expires: {new Date(session.expiresAt).toLocaleString()}</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-green-100 text-green-800 font-semibold">
                          Active
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </FormModal>
  );
}
