import type { Metadata } from 'next';
import { Suspense } from 'react';
import VerifyEmailClient from './VerifyEmailClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verify Email | Celestials Healing',
  referrer: 'no-referrer',
  robots: {
    index: false,
    follow: false,
  },
};

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center px-4">
          <p className="text-[#4a1a11] text-lg font-medium">Loading verification page...</p>
        </div>
      }
    >
      <VerifyEmailClient />
    </Suspense>
  );
}
