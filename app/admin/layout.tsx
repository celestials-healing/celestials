import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireAdminFromCookies } from '@/lib/auth';
import { AdminIdentityProvider } from './_components/AdminIdentityContext';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    default: 'Admin Dashboard',
    template: '%s | Admin — Celestials Healing',
  },
  description: 'Administrator management panel for Celestials Healing.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await requireAdminFromCookies();

  if (!auth.authorized) {
    if (auth.status === 401) {
      redirect('/login?redirect=%2Fadmin');
    }

    return (
      <div className="min-h-screen bg-[#fdf5e9] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] p-8 text-center">
          <h1 className="text-2xl font-bold text-[#2c2c2c] mb-2">
            {auth.status === 403 ? 'Access Denied' : 'Authorization Unavailable'}
          </h1>
          <p className="text-sm text-[#494949] mb-6">
            {auth.status === 403
              ? 'You do not have administrator permissions to access the admin panel.'
              : 'Administrator authorization is not properly configured.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="inline-block px-5 py-2.5 bg-[#541b0c] text-white text-sm font-medium rounded-lg hover:bg-[#38150e] transition-colors"
            >
              Return Home
            </Link>
            {auth.status === 403 && (
              <Link
                href="/login?redirect=%2Fadmin"
                className="inline-block px-5 py-2.5 border border-[#4a1a11]/35 bg-[#fdf3e3] text-[#4a1a11] text-sm font-medium rounded-lg hover:bg-[#f6cf92]/50 transition-colors"
              >
                Switch Account
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <AdminIdentityProvider
      initialAdmin={{
        email: auth.user.email ?? '',
        firstName: auth.user.firstName ?? '',
        lastName: auth.user.lastName ?? '',
      }}
    >
      {children}
    </AdminIdentityProvider>
  );
}
