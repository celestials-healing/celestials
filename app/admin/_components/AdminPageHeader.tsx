import React from 'react';

interface AdminPageHeaderProps {
  title: string;
  subtitle?: string;
  topSlot?: React.ReactNode;
  actions?: React.ReactNode;
}

/**
 * Shared warm cream-to-peach banner header used across all enhanced admin pages
 * so typography, vertical brown accent bar, sweeping wave ribbons, and action
 * alignment stay visually consistent with the main Dashboard.
 */
export default function AdminPageHeader({
  title,
  subtitle,
  topSlot,
  actions,
}: AdminPageHeaderProps) {
  return (
    <header className="relative overflow-hidden border-b border-[#4a1a11]/12 bg-gradient-to-r from-[#fdf5e9] via-[#f9e1bc] to-[#f4ca89] px-5 pt-6 pb-5 md:px-8">
      <svg
        viewBox="0 0 900 140"
        className="pointer-events-none absolute inset-0 h-full w-full"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M 320 140 C 460 10, 620 105, 900 12 L 900 140 Z"
          fill="#f2bd71"
          fillOpacity="0.45"
        />
        <path
          d="M 410 0 C 540 72, 690 8, 900 92 L 900 0 Z"
          fill="#ffffff"
          fillOpacity="0.34"
        />
        <path
          d="M 520 140 C 640 42, 760 112, 900 44 L 900 140 Z"
          fill="#fdecd2"
          fillOpacity="0.52"
        />
        <path
          d="M 620 0 C 715 55, 800 22, 900 62 L 900 0 Z"
          fill="#f0b664"
          fillOpacity="0.28"
        />
      </svg>

      <div className="relative">
        {topSlot && <div className="mb-3">{topSlot}</div>}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-stretch gap-3.5">
            <span
              className="w-1 shrink-0 rounded-full bg-[#541b0c]"
              aria-hidden="true"
            />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#2c2c2c] sm:text-2xl">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-1 text-xs text-[#494949] sm:text-sm">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
        </div>
      </div>
    </header>
  );
}
