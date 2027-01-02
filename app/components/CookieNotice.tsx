'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';

const COOKIE_NOTICE_STORAGE_KEY = 'celestials_essential_cookie_notice_dismissed_v1';
const COOKIE_NOTICE_EVENT = 'celestials-cookie-notice-change';

function subscribe(callback: () => void) {
  window.addEventListener(COOKIE_NOTICE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(COOKIE_NOTICE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function getClientSnapshot(): boolean {
  try {
    return !window.localStorage.getItem(COOKIE_NOTICE_STORAGE_KEY);
  } catch {
    return true;
  }
}

function getServerSnapshot(): boolean {
  return false;
}

export default function CookieNotice() {
  const visible = useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot);

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(COOKIE_NOTICE_STORAGE_KEY, '1');
      window.dispatchEvent(new Event(COOKIE_NOTICE_EVENT));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  };

  if (!visible) {
    return null;
  }

  return (
    <aside
      aria-label="Essential cookies notice"
      className="fixed bottom-3 right-3 left-3 sm:left-auto sm:max-w-md z-40 rounded-2xl border border-[#4a1a11]/20 bg-[#fdf5e9]/95 px-4 py-3 text-xs sm:text-sm text-[#4a1a11] shadow-[0_12px_30px_-8px_rgba(74,26,17,0.3)] backdrop-blur-sm"
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <p className="leading-relaxed">
          We use strictly essential cookies solely for secure sign-in and session management.{' '}
          <Link href="/Privacy-Policy" className="font-semibold underline hover:text-[#32120b]">
            Privacy Policy
          </Link>
        </p>
        <button
          type="button"
          onClick={handleDismiss}
          className="shrink-0 rounded-full bg-[#541b0c] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#3d1308] transition-colors cursor-pointer"
        >
          Got it
        </button>
      </div>
    </aside>
  );
}
