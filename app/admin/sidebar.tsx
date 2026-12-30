"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import {
  ChartBarIcon,
  SparklesIcon,
  CreditCardIcon,
  ChatBubbleLeftEllipsisIcon,
  XMarkIcon,
  UsersIcon,
} from "@heroicons/react/24/outline";

interface SidebarItemProps {
  icon: React.ReactNode;
  label: string;
  href: string;
  active: boolean;
  badgeCount?: number;
  onNavigate?: () => void;
}

const SidebarItem: React.FC<SidebarItemProps> = ({
  icon,
  label,
  href,
  active,
  badgeCount,
  onNavigate,
}) => {
  return (
    <Link
      href={href}
      title={label}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={`flex items-center rounded-lg px-3.5 py-2.5 text-sm transition-colors ${
        active
          ? "bg-[#541b0c] text-white font-semibold shadow-sm"
          : "text-[#4a1a11] hover:bg-[#4a1a11]/10 font-medium"
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="ml-3 truncate">{label}</span>
      {typeof badgeCount === "number" && badgeCount > 0 && (
        <span
          aria-label={`${badgeCount} new payment${badgeCount === 1 ? "" : "s"}`}
          className={`ml-auto inline-flex min-w-[1.35rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums shadow-xs ${
            active
              ? "bg-[#f6cf92] text-[#541b0c]"
              : "bg-[#541b0c] text-[#fdf5e9]"
          }`}
        >
          {badgeCount > 99 ? "99+" : badgeCount}
        </span>
      )}
    </Link>
  );
};

interface SidebarProps {
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

const Sidebar: React.FC<SidebarProps> = ({ isOpen, setIsOpen }) => {
  const pathname = usePathname() || "/admin";
  const isPaymentsRoute = pathname.startsWith("/admin/Payment");
  const [unseenPaymentsCount, setUnseenPaymentsCount] = useState(0);
  const unreadSeqRef = useRef(0);

  useEffect(() => {
    let active = true;

    const loadUnreadCount = async () => {
      const seq = ++unreadSeqRef.current;
      try {
        const res = await fetch("/api/razorpay/Payments/unread", {
          credentials: "include",
          headers: apiClient.getAuthHeaders(),
          cache: "no-store",
        });
        if (!active || seq !== unreadSeqRef.current || !res.ok) return;
        const data = await res.json().catch(() => null);
        if (
          active &&
          seq === unreadSeqRef.current &&
          data?.success &&
          typeof data.unseenCount === "number"
        ) {
          setUnseenPaymentsCount(Math.max(0, Math.trunc(data.unseenCount)));
        }
      } catch {
        // Leave badge unchanged on transient background fetch failures
      }
    };

    if (isPaymentsRoute) {
      unreadSeqRef.current += 1;
    } else {
      void loadUnreadCount();
    }

    const handleUnseenUpdated = (event: Event) => {
      const custom = event as CustomEvent<{ unseenCount?: unknown }>;
      unreadSeqRef.current += 1;
      if (typeof custom.detail?.unseenCount === "number") {
        setUnseenPaymentsCount(Math.max(0, Math.trunc(custom.detail.unseenCount)));
      } else if (!isPaymentsRoute) {
        void loadUnreadCount();
      }
    };

    window.addEventListener("celestials:payments-unseen-updated", handleUnseenUpdated);
    return () => {
      active = false;
      window.removeEventListener("celestials:payments-unseen-updated", handleUnseenUpdated);
    };
  }, [isPaymentsRoute, pathname]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, setIsOpen]);

  const closeMobileDrawer = () => {
    setIsOpen(false);
  };

  const navItems = [
    {
      label: "Dashboard",
      href: "/admin",
      icon: <ChartBarIcon className="h-5 w-5" />,
      active: pathname === "/admin",
    },
    {
      label: "Users",
      href: "/admin/Users",
      icon: <UsersIcon className="h-5 w-5" />,
      active: pathname.startsWith("/admin/Users"),
    },
    {
      label: "Services",
      href: "/admin/Services",
      icon: <SparklesIcon className="h-5 w-5" />,
      active: pathname.startsWith("/admin/Services"),
    },
    {
      label: "Payments",
      href: "/admin/Payment",
      icon: <CreditCardIcon className="h-5 w-5" />,
      active: isPaymentsRoute,
      badgeCount: isPaymentsRoute ? 0 : unseenPaymentsCount,
    },
    {
      label: "Messages",
      href: "/admin/message",
      icon: <ChatBubbleLeftEllipsisIcon className="h-5 w-5" />,
      active: pathname.startsWith("/admin/message"),
    },
  ];

  return (
    <>
      {/* Mobile drawer backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={closeMobileDrawer}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        aria-label="Admin navigation"
        className={`fixed inset-y-0 left-0 z-50 flex h-full w-60 flex-col justify-between overflow-hidden border-r border-[#4a1a11]/15 bg-gradient-to-b from-[#f6cf92] via-[#f8d7a1] to-[#f4c782] text-[#4a1a11] transition-transform duration-300 ease-in-out lg:fixed lg:top-0 lg:bottom-0 lg:left-0 lg:z-30 lg:h-auto lg:w-60 lg:translate-x-0 lg:overflow-y-auto ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div>
          {/* Top Brand Header inside Sidebar */}
          <div className="flex items-center justify-between border-b border-[#4a1a11]/15 px-4 py-4 lg:justify-center">
            <Link
              href="/"
              onClick={closeMobileDrawer}
              className="flex items-center justify-center"
              title="Celestials Healing"
            >
              <Image
                src="/Logo (3).png"
                alt="Celestials Healing Logo"
                width={120}
                height={120}
                unoptimized
                className="h-20 w-20 object-contain"
                priority
              />
            </Link>
            <button
              type="button"
              onClick={closeMobileDrawer}
              aria-label="Close navigation menu"
              className="rounded-md p-1.5 text-[#4a1a11]/80 hover:bg-[#4a1a11]/10 hover:text-[#4a1a11] lg:hidden"
            >
              <XMarkIcon className="h-5 w-5" />
            </button>
          </div>

          <div className="pt-4">
            <nav className="space-y-1 px-3">
              {navItems.map((item) => (
                <SidebarItem
                  key={item.href}
                  icon={item.icon}
                  label={item.label}
                  href={item.href}
                  active={item.active}
                  badgeCount={item.badgeCount}
                  onNavigate={closeMobileDrawer}
                />
              ))}
            </nav>
          </div>
        </div>

        {/* Bottom Lotus Watermark + Sweeping Mahogany Wave */}
        <div
          className="pointer-events-none relative mt-auto select-none pt-6"
          aria-hidden="true"
        >
          <div className="-mb-2 flex justify-center">
            <svg viewBox="0 0 180 96" className="h-28 w-44">
              <path
                d="M90 10 C80 30, 77 52, 90 74 C103 52, 100 30, 90 10 Z"
                fill="#fbe6c2"
                fillOpacity="0.62"
              />
              <path
                d="M65 20 C62 41, 69 60, 86 76 C83 54, 77 35, 65 20 Z"
                fill="#fbe6c2"
                fillOpacity="0.54"
              />
              <path
                d="M115 20 C103 35, 97 54, 94 76 C111 60, 118 41, 115 20 Z"
                fill="#fbe6c2"
                fillOpacity="0.54"
              />
              <path
                d="M42 36 C47 55, 60 69, 82 78 C71 58, 59 44, 42 36 Z"
                fill="#fbe6c2"
                fillOpacity="0.45"
              />
              <path
                d="M138 36 C121 44, 109 58, 98 78 C120 69, 133 55, 138 36 Z"
                fill="#fbe6c2"
                fillOpacity="0.45"
              />
              <path
                d="M22 54 C35 69, 55 78, 78 81 C61 68, 42 58, 22 54 Z"
                fill="#fbe6c2"
                fillOpacity="0.35"
              />
              <path
                d="M158 54 C138 58, 119 68, 102 81 C125 78, 145 69, 158 54 Z"
                fill="#fbe6c2"
                fillOpacity="0.35"
              />
            </svg>
          </div>
          <svg
            viewBox="0 0 240 68"
            className="block h-16 w-full text-[#541b0c]"
            preserveAspectRatio="none"
            fill="currentColor"
          >
            <path d="M0 36 C 58 30, 112 44, 166 26 C 202 14, 224 4, 240 0 L 240 68 L 0 68 Z" />
          </svg>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
