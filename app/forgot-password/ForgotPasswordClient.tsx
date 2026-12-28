'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { validateEmailAddress } from '@/lib/password-policy';
import WaveBackdrop from '../components/WaveBackdrop';

export default function ForgotPasswordClient() {
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [submittedEmail, setSubmittedEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const resultFocusRef = useRef<HTMLDivElement | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const emailCheck = validateEmailAddress(email);
    if (!emailCheck.valid) {
      setFieldError(emailCheck.error || 'Please enter a valid email address');
      return;
    }

    const normalizedEmail = email.trim();
    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldError('');
    setSubmitError('');

    try {
      const response = await apiClient.forgotPassword(normalizedEmail);

      if (response.success) {
        setSubmittedEmail(normalizedEmail.toLowerCase());
        setSuccessMessage(
          response.message ||
            'If an account exists for that email, password reset instructions have been sent.'
        );
        if (typeof window !== 'undefined') {
          window.requestAnimationFrame(() => {
            resultFocusRef.current?.focus();
          });
        }
        return;
      }

      if (response.errors?.length) {
        const emailErr = response.errors.find((err) => err.field === 'email');
        if (emailErr) {
          setFieldError(emailErr.message);
          return;
        }
      }

      setSubmitError(
        response.message ||
          'Unable to process your request right now. Please try again later.'
      );
    } catch {
      setSubmitError('Network error. Please check your connection and try again.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleUseDifferentEmail = () => {
    setSuccessMessage('');
    setSubmitError('');
    setFieldError('');
  };

  return (
    <div className="relative overflow-hidden min-h-screen bg-[#fdf5e9] flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />

      <div className="relative z-10 w-full max-w-md bg-[#ffffff] rounded-2xl shadow-lg border border-[#4a1a11]/10 p-6 sm:p-8">
        <div className="text-center mb-6">
          <div className="mx-auto mb-4 w-12 h-12 rounded-full bg-[#f6cf92]/40 border border-[#4a1a11]/15 flex items-center justify-center text-[#541b0c]">
            <Mail className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1
            className="text-3xl font-bold text-[#4a1a11]"
            style={{ fontFamily: 'Playfair Display, serif' }}
          >
            Forgot Password
          </h1>
          <p className="mt-2 text-sm text-[#4a1a11]/85">
            Enter your email address and we will send you a link to reset your password.
          </p>
        </div>

        {successMessage ? (
          <div
            ref={resultFocusRef}
            tabIndex={-1}
            role="status"
            aria-live="polite"
            className="outline-none space-y-5"
          >
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-emerald-950">
              <div className="flex items-start gap-3">
                <CheckCircle2
                  className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="text-sm space-y-2">
                  <p className="font-semibold">Check your inbox</p>
                  <p>{successMessage}</p>
                  {submittedEmail && (
                    <p className="text-xs text-emerald-900/80">
                      Requested for <span className="font-medium break-all">{submittedEmail}</span>.
                      If you do not see the email within a few minutes, please check your spam or junk folder.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <Link
                href="/login"
                className="w-full text-center bg-[#541b0c] text-[#f6cf92] py-3 px-4 rounded-xl font-semibold hover:bg-[#3f1409] transition duration-200"
              >
                Back to Sign In
              </Link>
              <button
                type="button"
                onClick={handleUseDifferentEmail}
                className="w-full text-center border border-[#4a1a11]/25 text-[#4a1a11] py-2.5 px-4 rounded-xl text-sm font-medium hover:bg-[#fdf5e9] transition duration-200 cursor-pointer"
              >
                Send to a different email
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {submitError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-sm text-red-900 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="forgot-password-email"
                className="block text-sm font-semibold text-[#4a1a11] mb-1.5"
              >
                Email Address
              </label>
              <input
                id="forgot-password-email"
                type="email"
                name="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldError) setFieldError('');
                  if (submitError) setSubmitError('');
                }}
                placeholder="Enter your email address"
                autoComplete="email"
                required
                aria-invalid={Boolean(fieldError)}
                className="w-full px-4 py-2.5 bg-[#fdf5e9]/60 border border-[#4a1a11]/25 rounded-lg text-[#2c2c2c] placeholder:text-[#4a1a11]/50 focus:outline-none focus:ring-2 focus:ring-[#541b0c]"
              />
              {fieldError && (
                <p className="mt-1.5 text-sm text-red-700">{fieldError}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-[#541b0c] text-[#f6cf92] py-3 px-4 rounded-xl font-semibold hover:bg-[#3f1409] transition duration-200 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isSubmitting ? 'Sending Reset Link...' : 'Send Reset Link'}
            </button>

            <div className="pt-2 text-center">
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#541b0c] hover:underline"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back to Sign In
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
