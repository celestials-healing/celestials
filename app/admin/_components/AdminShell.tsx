"use client";

import React, { useState } from "react";
import { Bars3Icon } from "@heroicons/react/24/outline";
import Sidebar from "../sidebar";

interface AdminShellProps {
  children: React.ReactNode;
  pageTitle?: string;
}

/**
 * Shared responsive admin shell providing consistent sidebar navigation on
 * desktop (full w-64 at xl, compact icon rail w-20 at lg) and a single mobile
 * drawer trigger on viewports below lg.
 */
export default function AdminShell({ children, pageTitle }: AdminShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div
      data-admin-shell="true"
      className="flex min-h-screen w-full overflow-x-hidden bg-[#fdf5e9] text-[#2c2c2c]"
    >
      <Sidebar isOpen={sidebarOpen} setIsOpen={setSidebarOpen} />

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        {/* Single mobile top bar */}
        <div className="flex items-center gap-3 border-b border-[#4a1a11]/15 bg-[#fae3be] px-4 py-2.5 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={sidebarOpen}
            className="rounded-md border border-[#4a1a11]/25 bg-white/85 p-1.5 text-[#4a1a11] hover:bg-white"
          >
            <Bars3Icon className="h-5 w-5" />
          </button>
          {pageTitle && (
            <span className="truncate text-base font-semibold text-[#4a1a11]">
              {pageTitle}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
