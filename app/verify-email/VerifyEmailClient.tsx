'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, MailCheck, Send } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/AuthContext';
import {
  isValidEmailAddress,
  sanitizeVerificationRedirectPath,
} from '@/lib/password-policy';
import WaveBackdrop from '../components/WaveBackdrop';

type VerifyViewState = 'confirm' | 'submitting' | 'verified' | 'error' | 'no-token';

const TOKEN_FORMAT_RE = /^[a-f0-9]{64}$/i;

export function isTransientVerificationResponse(status: number | undefined): boolean {
  return status === 0 || status === 429 || (status !== undefined && status >= 500);
}

export default function VerifyEmailClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isLoggedIn, refreshUser } = useAuth();

  const rawTokenParam = searchParams.get('token') ?? '';
  const hasValidTokenParam = TOKEN_FORMAT_RE.test(rawTokenParam);
  const safeRedirect = sanitizeVerificationRedirectPath(
    searchParams.get('redirect'),
    '/'
  );

  const [token] = useState<string>(() => (hasValidTokenParam ? rawTokenParam : ''));
  const [viewState, setViewState] = useState<VerifyViewState>(() =>
    hasValidTokenParam ? 'confirm' : 'no-token'
  );
  const [statusMessage, setStatusMessage] = useState<string>(() =>
    hasValidTokenParam
      ? ''
      : rawTokenParam
        ? 'This verification link is invalid or incomplete. You can request a new verification email below.'
        : ''
  );
  const [retryNotice, setRetryNotice] = useState<string>('');
  const submittingRef = useRef(false);
  const resultFocusRef = useRef<HTMLHeadingElement | null>(null);

  const focusOutcomeHeading = () => {
    if (typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      resultFocusRef.current?.focus();
    });
  };

  const [resendEmail, setResendEmail] = useState('');
  const [resendError, setResendError] = useState('');
  const [resendFeedback, setResendFeedback] = useState('');
  const [isResending, setIsResending] = useState(false);

  const clearTokenFromUrlBar = () => {
    if (typeof window === 'undefined') return;
    const cleanUrl =
      safeRedirect !== '/'
        ? `/verify-email?redirect=${encodeURIComponent(safeRedirect)}`
        : '/verify-email';
    window.history.replaceState(null, '', cleanUrl);
  };

  const handleConfirmVerification = async () => {
    if (!token || submittingRef.current) return;

    submittingRef.current = true;
    setViewState('submitting');
    setStatusMessage('');
    setRetryNotice('');

    try {
      const response =
        typeof apiClient?.verifyEmail === 'function'
          ? await apiClient.verifyEmail(token)
          : await (async () => {
              const res = await fetch('/api/auth/verify-email', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ token }),
              });
              const payload = (await res.json()) as {
                success?: boolean;
                message?: string;
              };
              return {
                success: Boolean(payload.success),
                message: payload.message || '',
                status: res.status,
              };
            })();

      if (response.success) {
        clearTokenFromUrlBar();
        if (isLoggedIn) {
          try {
            await refreshUser();
          } catch {
            // Non-fatal if client auth refresh fails temporarily
          }
        }
        setViewState('verified');
        setStatusMessage(
          response.message || 'Your email address has been verified successfully.'
        );
        focusOutcomeHeading();
        return;
      }

      if (isTransientVerificationResponse(response.status)) {
        // Keep token and URL intact so temporary network/rate-limit errors can be retried
        setViewState('confirm');
        setRetryNotice(
          response.status === 429
            ? response.message || 'Too many attempts. Please wait a moment and try again.'
            : 'Unable to reach the server right now. Please try clicking Verify My Email again.'
        );
        return;
      }

      clearTokenFromUrlBar();
      setViewState('error');
      setStatusMessage(
        response.message ||
          'This verification link is invalid or has expired. Please request a new verification email.'
      );
      focusOutcomeHeading();
    } catch {
      setViewState('confirm');
      setRetryNotice('Network connection interrupted. Please try clicking Verify My Email again.');
    } finally {
      submittingRef.current = false;
    }
  };

  const handleResendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isResending) return;

    setResendError('');
    setResendFeedback('');

    const normalizedEmail = resendEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setResendError('Email address is required.');
      return;
    }
    if (!isValidEmailAddress(normalizedEmail)) {
      setResendError('Please enter a valid email address.');
      return;
    }

    setIsResending(true);
    try {
      const response = await apiClient.resendVerification(
        normalizedEmail,
        safeRedirect !== '/' ? safeRedirect : undefined
      );
      if (response.success) {
        setResendFeedback(
          response.message ||
            'If an eligible unverified account exists for that email, verification instructions have been sent.'
        );
      } else {
        const fieldMsg = response.errors?.[0]?.message;
        setResendError(
          fieldMsg ||
            response.message ||
            'Unable to send verification email right now. Please try again later.'
        );
      }
    } catch {
      setResendError('Something went wrong. Please try again.');
    } finally {
      setIsResending(false);
    }
  };

  const handleContinue = () => {
    if (isLoggedIn) {
      router.push(safeRedirect);
    } else {
      const loginTarget =
        safeRedirect !== '/'
          ? `/login?redirect=${encodeURIComponent(safeRedirect)}`
          : '/login';
      router.push(loginTarget);
    }
  };

  const showResendSection = viewState === 'error' || viewState === 'no-token';

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pb-16 sm:pb-24 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />

      <div className="relative z-10 min-h-screen flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-lg">
          <div className="text-center mb-8">
            <h1
              className="text-4xl md:text-5xl font-bold italic text-[#4a1a11] mb-3"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Email Verification
            </h1>
            <p
              className="text-base sm:text-lg text-[#4a1a11]/90"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Confirm your email address with Celestials Healing
            </p>
          </div>

          <div className="bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/15 rounded-3xl shadow-[0_20px_48px_-12px_rgba(74,26,17,0.22)] p-6 sm:p-8 text-[#2c2c2c]">
            {viewState === 'confirm' && (
              <div className="text-center space-y-5">
                <div className="w-14 h-14 mx-auto rounded-full bg-[#4a1a11]/10 flex items-center justify-center text-[#4a1a11]">
                  <MailCheck className="w-7 h-7" aria-hidden="true" />
                </div>
                <div className="space-y-2">
                  <h2
                    className="text-2xl font-bold text-[#4a1a11]"
                    style={{ fontFamily: 'Playfair Display' }}
                  >
                    Confirm Email Verification
                  </h2>
                  <p className="text-sm sm:text-base text-[#494949]">
                    Click the button below to verify your email address. For your security, verification only completes when you confirm here.
                  </p>
                </div>

                {retryNotice && (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 text-left"
                  >
                    {retryNotice}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleConfirmVerification}
                  className="w-full px-6 py-3.5 text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45)] transition duration-200 cursor-pointer"
                  style={{ fontFamily: 'Playfair Display' }}
                >
                  Verify My Email
                </button>
                <div className="pt-2 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRetryNotice('');
                      setStatusMessage('');
                      setViewState('no-token');
                    }}
                    className="text-sm font-semibold text-[#541b0c] hover:underline cursor-pointer"
                  >
                    Request a new verification email
                  </button>
                  <Link
                    href="/login"
                    className="text-sm font-semibold text-[#541b0c]/85 hover:underline"
                  >
                    Return to Sign In
                  </Link>
                </div>
              </div>
            )}

            {viewState === 'submitting' && (
              <div className="text-center py-6 space-y-4" aria-busy="true" role="status">
                <div className="w-10 h-10 border-4 border-[#4a1a11] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-base font-medium text-[#4a1a11]">
                  Verifying your email address...
                </p>
              </div>
            )}

            {viewState === 'verified' && (
              <div className="text-center space-y-5" role="status" aria-live="polite">
                <div className="w-14 h-14 mx-auto rounded-full bg-green-100 flex items-center justify-center text-green-700">
                  <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
                </div>
                <div className="space-y-2">
                  <h2
                    ref={resultFocusRef}
                    tabIndex={-1}
                    className="text-2xl font-bold text-[#4a1a11] outline-none"
                    style={{ fontFamily: 'Playfair Display' }}
                  >
                    Email Verified
                  </h2>
                  <p className="text-sm sm:text-base text-[#494949]">{statusMessage}</p>
                </div>
                <button
                  type="button"
                  onClick={handleContinue}
                  className="w-full px-6 py-3.5 text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45)] transition duration-200 cursor-pointer"
                  style={{ fontFamily: 'Playfair Display' }}
                >
                  {isLoggedIn ? 'Continue' : 'Sign In to Your Account'}
                </button>
              </div>
            )}

            {viewState === 'error' && (
              <div className="space-y-4 mb-6" role="alert">
                <div className="flex items-start gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-800">
                  <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
                  <p className="text-sm">{statusMessage}</p>
                </div>
              </div>
            )}

            {viewState === 'no-token' && statusMessage && (
              <div className="space-y-4 mb-6" role="alert">
                <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
                  <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" aria-hidden="true" />
                  <p className="text-sm">{statusMessage}</p>
                </div>
              </div>
            )}

            {showResendSection && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <h2
                    ref={resultFocusRef}
                    tabIndex={-1}
                    className="text-xl font-bold text-[#4a1a11] outline-none"
                    style={{ fontFamily: 'Playfair Display' }}
                  >
                    Request a New Verification Email
                  </h2>
                  <p className="text-sm text-[#494949]">
                    Enter your account email address and we will send verification instructions if your account is still unverified.
                  </p>
                </div>

                <form onSubmit={handleResendSubmit} className="space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="resend-email"
                      className="block text-sm font-semibold text-[#4a1a11] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="resend-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={resendEmail}
                      onChange={(e) => {
                        setResendEmail(e.target.value);
                        if (resendError) setResendError('');
                      }}
                      placeholder="Enter your registered email"
                      className="w-full px-4 py-3 bg-white border border-[#4a1a11]/20 rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition"
                    />
                    {resendError && (
                      <p className="text-red-600 text-xs mt-1.5" role="alert">
                        {resendError}
                      </p>
                    )}
                  </div>

                  {resendFeedback && (
                    <div
                      className="rounded-xl border border-green-300 bg-green-50 p-3 text-sm text-green-800"
                      role="status"
                      aria-live="polite"
                    >
                      {resendFeedback}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isResending}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 text-base font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-md transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    style={{ fontFamily: 'Playfair Display' }}
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    {isResending ? 'Sending Link...' : 'Resend Verification Email'}
                  </button>
                </form>

                <div className="pt-2 text-center text-sm text-[#4a1a11]">
                  <Link href="/login" className="font-semibold hover:underline">
                    Back to Sign In
                  </Link>
                  {' · '}
                  <Link href="/" className="font-semibold hover:underline">
                    Go to Home
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
