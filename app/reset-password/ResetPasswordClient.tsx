'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/AuthContext';
import {
  PASSWORD_REQUIREMENTS_HINT,
  validatePasswordComplexity,
} from '@/lib/password-policy';
import WaveBackdrop from '../components/WaveBackdrop';

type ResetViewState = 'form' | 'submitting' | 'success' | 'invalid';

const TOKEN_FORMAT_RE = /^[a-f0-9]{64}$/i;

export function isTransientResetResponse(status: number | undefined): boolean {
  return status === 0 || status === 429 || (status !== undefined && status >= 500);
}

export default function ResetPasswordClient() {
  const searchParams = useSearchParams();
  const { isLoggedIn, refreshUser } = useAuth();

  const rawTokenParam = searchParams.get('token') ?? '';
  const hasValidTokenParam = TOKEN_FORMAT_RE.test(rawTokenParam);

  const [token] = useState<string>(() => (hasValidTokenParam ? rawTokenParam : ''));
  const [viewState, setViewState] = useState<ResetViewState>(() =>
    hasValidTokenParam ? 'form' : 'invalid'
  );
  const [invalidReason, setInvalidReason] = useState<string>(() =>
    hasValidTokenParam
      ? ''
      : rawTokenParam
        ? 'This password reset link is invalid or incomplete. Please request a new reset link.'
        : 'Missing password reset token. Please request a new password reset link.'
  );

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<{
    password?: string;
    confirmPassword?: string;
  }>({});
  const [retryNotice, setRetryNotice] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const submittingRef = useRef(false);
  const resultFocusRef = useRef<HTMLHeadingElement | null>(null);

  const focusOutcomeHeading = () => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      resultFocusRef.current?.focus();
    });
  };

  const clearTokenFromUrlBar = () => {
    if (typeof window === 'undefined') return;
    window.history.replaceState(null, '', '/reset-password');
  };

  const validateForm = () => {
    const nextErrors: { password?: string; confirmPassword?: string } = {};

    if (!password) {
      nextErrors.password = 'New password is required';
    } else {
      const check = validatePasswordComplexity(password);
      if (!check.valid) {
        nextErrors.password = check.errors[0];
      }
    }

    if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match';
    }

    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || submittingRef.current) return;

    setRetryNotice('');
    if (!validateForm()) return;

    submittingRef.current = true;
    setViewState('submitting');

    try {
      const response = await apiClient.resetPassword({
        token,
        password,
        confirmPassword,
      });

      if (response.success) {
        clearTokenFromUrlBar();
        if (isLoggedIn) {
          try {
            await refreshUser();
          } catch {
            // Non-fatal if client auth refresh fails
          }
        }
        setSuccessMessage(
          response.message ||
            'Your password has been reset successfully. You can now sign in with your new password.'
        );
        setViewState('success');
        focusOutcomeHeading();
        return;
      }

      if (response.errors?.length) {
        const nextFieldErrors: { password?: string; confirmPassword?: string } = {};
        for (const err of response.errors) {
          if (err.field === 'password') nextFieldErrors.password = err.message;
          if (err.field === 'confirmPassword') nextFieldErrors.confirmPassword = err.message;
        }
        if (Object.keys(nextFieldErrors).length > 0) {
          setFieldErrors(nextFieldErrors);
          setViewState('form');
          return;
        }
      }

      if (isTransientResetResponse(response.status)) {
        // Keep token and URL intact so temporary network/rate-limit errors can be retried
        setRetryNotice(
          response.message ||
            'We could not complete your password reset right now. Please try again.'
        );
        setViewState('form');
        return;
      }

      clearTokenFromUrlBar();
      setInvalidReason(
        response.message ||
          'This password reset link is invalid or has expired. Please request a new reset link.'
      );
      setViewState('invalid');
      focusOutcomeHeading();
    } catch {
      setRetryNotice('Network error. Please check your connection and try again.');
      setViewState('form');
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <div className="relative overflow-hidden min-h-screen bg-[#fdf5e9] flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />

      <div className="relative z-10 w-full max-w-md bg-[#ffffff] rounded-2xl shadow-lg border border-[#4a1a11]/10 p-6 sm:p-8">
        {viewState === 'success' ? (
          <div className="text-center space-y-5">
            <div className="mx-auto w-14 h-14 rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-800">
              <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
            </div>
            <h1
              ref={resultFocusRef}
              tabIndex={-1}
              className="text-2xl sm:text-3xl font-bold text-[#4a1a11] outline-none"
              style={{ fontFamily: 'Playfair Display, serif' }}
            >
              Password Updated
            </h1>
            <p className="text-sm text-[#4a1a11]/85">{successMessage}</p>
            <Link
              href="/login"
              className="block w-full bg-[#541b0c] text-[#f6cf92] py-3 px-4 rounded-xl font-semibold hover:bg-[#3f1409] transition duration-200"
            >
              Continue to Sign In
            </Link>
          </div>
        ) : viewState === 'invalid' ? (
          <div className="text-center space-y-5">
            <div className="mx-auto w-14 h-14 rounded-full bg-amber-100 border border-amber-300 flex items-center justify-center text-[#541b0c]">
              <AlertCircle className="w-7 h-7" aria-hidden="true" />
            </div>
            <h1
              ref={resultFocusRef}
              tabIndex={-1}
              className="text-2xl sm:text-3xl font-bold text-[#4a1a11] outline-none"
              style={{ fontFamily: 'Playfair Display, serif' }}
            >
              Reset Link Unavailable
            </h1>
            <p className="text-sm text-[#4a1a11]/85">{invalidReason}</p>
            <div className="flex flex-col gap-3">
              <Link
                href="/forgot-password"
                className="w-full bg-[#541b0c] text-[#f6cf92] py-3 px-4 rounded-xl font-semibold hover:bg-[#3f1409] transition duration-200"
              >
                Request a New Reset Link
              </Link>
              <Link
                href="/login"
                className="text-sm font-semibold text-[#541b0c] hover:underline"
              >
                Back to Sign In
              </Link>
            </div>
          </div>
        ) : (
          <div>
            <div className="text-center mb-6">
              <div className="mx-auto mb-4 w-12 h-12 rounded-full bg-[#f6cf92]/40 border border-[#4a1a11]/15 flex items-center justify-center text-[#541b0c]">
                <KeyRound className="w-6 h-6" aria-hidden="true" />
              </div>
              <h1
                className="text-3xl font-bold text-[#4a1a11]"
                style={{ fontFamily: 'Playfair Display, serif' }}
              >
                Reset Password
              </h1>
              <p className="mt-2 text-sm text-[#4a1a11]/85">
                Choose a strong new password for your Celestials Healing account.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              {retryNotice && (
                <div
                  role="alert"
                  className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-sm text-amber-950 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{retryNotice}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-sm font-semibold text-[#4a1a11] mb-1.5"
                >
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="reset-new-password"
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    placeholder="Enter your new password"
                    autoComplete="new-password"
                    required
                    aria-invalid={Boolean(fieldErrors.password)}
                    className="w-full px-4 py-2.5 pr-11 bg-[#fdf5e9]/60 border border-[#4a1a11]/25 rounded-lg text-[#2c2c2c] placeholder:text-[#4a1a11]/50 focus:outline-none focus:ring-2 focus:ring-[#541b0c]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-[#541b0c]/80 hover:text-[#541b0c] cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-[#4a1a11]/75">
                  {PASSWORD_REQUIREMENTS_HINT}
                </p>
                {fieldErrors.password && (
                  <p className="mt-1 text-sm text-red-700">{fieldErrors.password}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-sm font-semibold text-[#4a1a11] mb-1.5"
                >
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    id="reset-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (fieldErrors.confirmPassword) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          confirmPassword: undefined,
                        }));
                      }
                    }}
                    placeholder="Re-enter your new password"
                    autoComplete="new-password"
                    required
                    aria-invalid={Boolean(fieldErrors.confirmPassword)}
                    className="w-full px-4 py-2.5 pr-11 bg-[#fdf5e9]/60 border border-[#4a1a11]/25 rounded-lg text-[#2c2c2c] placeholder:text-[#4a1a11]/50 focus:outline-none focus:ring-2 focus:ring-[#541b0c]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword
                        ? 'Hide confirm password'
                        : 'Show confirm password'
                    }
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-[#541b0c]/80 hover:text-[#541b0c] cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {fieldErrors.confirmPassword && (
                  <p className="mt-1 text-sm text-red-700">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={viewState === 'submitting'}
                className="w-full bg-[#541b0c] text-[#f6cf92] py-3 px-4 rounded-xl font-semibold hover:bg-[#3f1409] transition duration-200 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {viewState === 'submitting' ? 'Resetting Password...' : 'Reset Password'}
              </button>

              <div className="pt-1 text-center">
                <Link
                  href="/login"
                  className="text-sm font-semibold text-[#541b0c] hover:underline"
                >
                  Back to Sign In
                </Link>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
