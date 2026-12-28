import type { Metadata } from 'next';
import { Suspense } from 'react';
import ResetPasswordClient from './ResetPasswordClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Reset Password | Celestials Healing',
  referrer: 'no-referrer',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center px-4">
          <p className="text-[#4a1a11] text-lg font-medium">Loading password reset page...</p>
        </div>
      }
    >
      <ResetPasswordClient />
    </Suspense>
  );
}
