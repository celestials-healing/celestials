import type { Metadata } from 'next';
import { Suspense } from 'react';
import ForgotPasswordClient from './ForgotPasswordClient';

export const metadata: Metadata = {
  title: 'Forgot Password | Celestials Healing',
  referrer: 'no-referrer',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ForgotPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fdf5e9] flex items-center justify-center px-4">
          <p className="text-[#4a1a11] text-lg font-medium">Loading password recovery...</p>
        </div>
      }
    >
      <ForgotPasswordClient />
    </Suspense>
  );
}
