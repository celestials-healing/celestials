"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";

export interface AdminIdentityUser {
  email: string;
  firstName: string;
  lastName: string;
}

const AdminIdentityContext = createContext<AdminIdentityUser | null>(null);

export function AdminIdentityProvider({
  initialAdmin,
  children,
}: {
  initialAdmin: AdminIdentityUser | null;
  children: React.ReactNode;
}) {
  const { isLoading, isLoggedIn, isAdmin, refreshUser } = useAuth();
  const [restoredFromCache, setRestoredFromCache] = useState(false);

  // Re-validate session if browser Back/Forward restores /admin from bfcache
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setRestoredFromCache(true);
        void refreshUser();
        window.location.reload();
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [refreshUser]);

  const sessionLost = !isLoading && (!isLoggedIn || !isAdmin);

  // If active admin session is lost while viewing /admin (e.g., multi-tab logout), exit /admin
  useEffect(() => {
    if (!sessionLost) return;
    const timer = setTimeout(() => {
      if (typeof window !== "undefined" && window.location.pathname.startsWith("/admin")) {
        window.location.replace("/");
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [sessionLost]);

  if (restoredFromCache || sessionLost) {
    return null;
  }

  return (
    <AdminIdentityContext.Provider value={initialAdmin}>
      {children}
    </AdminIdentityContext.Provider>
  );
}

/**
 * Resolves the authenticated administrator identity from the server-verified
 * AdminLayout session first, falling back to AuthContext if available.
 */
export function useAdminIdentity(): AdminIdentityUser | null {
  const serverAdmin = useContext(AdminIdentityContext);
  const { user: clientUser, isLoading, isLoggedIn, isAdmin } = useAuth();

  if (!isLoading && (!isLoggedIn || !isAdmin)) {
    return null;
  }

  if (serverAdmin?.email) {
    return serverAdmin;
  }

  if (clientUser?.isAdmin && clientUser.email) {
    return {
      email: clientUser.email,
      firstName: clientUser.firstName ?? "",
      lastName: clientUser.lastName ?? "",
    };
  }

  return null;
}

export function formatAdminDisplayName(admin: AdminIdentityUser | null): string {
  if (!admin) return "";
  return [admin.firstName, admin.lastName]
    .filter((part) => typeof part === "string" && part.trim().length > 0)
    .map((part) => part.trim())
    .join(" ");
}
