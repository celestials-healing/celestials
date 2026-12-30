"use client";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { 
  ChevronDown, 
  Menu, 
  X, 
  ShieldCheck,
  LogOut,
  Home
} from "lucide-react";

import Image from "next/image";
import { useAuth } from "@/lib/AuthContext";
import ConfirmDialog from "@/app/admin/_components/ConfirmDialog";

const Navbar = () => {
  const [isDropdownOpen, setIsDropdownOpen] = useState<string | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isHeaderVisible, setIsHeaderVisible] = useState(true);
  const logoutInFlightRef = useRef(false);
  const lastScrollYRef = useRef(0);
  
  const offeringsRef = useRef<HTMLDivElement>(null);

  const toggleDropdown = (name: string) => {
     setIsDropdownOpen(prev => (prev === name ? null : name));
  };

  const closeAllDropdowns = () => {
     setIsDropdownOpen(null);
  };

  const { user, isLoading, isLoggedIn, isAdmin, logout } = useAuth();
  const pathname = usePathname();
  const isAdminRoute = pathname?.startsWith("/admin") ?? false;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const isOutsideOfferings = offeringsRef.current && !offeringsRef.current.contains(event.target as Node);
      
      if (isOutsideOfferings) {
        setIsDropdownOpen(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 768) {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (isAdminRoute) {
      return;
    }

    lastScrollYRef.current = window.scrollY;

    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      const delta = currentScrollY - lastScrollYRef.current;

      if (currentScrollY <= 24) {
        setIsHeaderVisible(true);
        lastScrollYRef.current = currentScrollY;
      } else if (delta >= 8) {
        if (currentScrollY > 80 && !isDropdownOpen && !isMobileMenuOpen) {
          setIsHeaderVisible(false);
        }
        lastScrollYRef.current = currentScrollY;
      } else if (delta <= -8) {
        setIsHeaderVisible(true);
        lastScrollYRef.current = currentScrollY;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [isAdminRoute, isDropdownOpen, isMobileMenuOpen]);

  const requestLogout = () => {
    if (logoutInFlightRef.current) return;
    setIsLogoutConfirmOpen(true);
  };

  const handleCancelLogout = () => {
    if (logoutInFlightRef.current) return;
    setIsLogoutConfirmOpen(false);
  };

  const handleConfirmLogout = async () => {
    if (logoutInFlightRef.current) return;
    logoutInFlightRef.current = true;
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      logoutInFlightRef.current = false;
      setIsLoggingOut(false);
      setIsLogoutConfirmOpen(false);
      if (typeof window !== 'undefined') {
        window.location.replace('/');
      }
    }
  };

  const closeMobileMenu = () => setIsMobileMenuOpen(false);
  const headerVisible =
    isAdminRoute ||
    isMobileMenuOpen ||
    isDropdownOpen !== null ||
    isLogoutConfirmOpen ||
    isHeaderVisible;

  return (
    <>
    <div
      className={
        isAdminRoute
          ? "fixed top-0 left-0 right-0 z-40 border-b border-[#4a1a11]/15 bg-[#f6cf92] lg:left-60"
          : `fixed top-0 left-0 right-0 z-50 px-3 sm:px-6 pt-3 pointer-events-none transition-all duration-300 ease-in-out ${
              headerVisible ? "translate-y-0 opacity-100" : "-translate-y-full opacity-0"
            }`
      }
    >
      <div
        className={
          isAdminRoute
            ? "mx-auto max-w-full px-4 sm:px-6 lg:px-8"
            : `max-w-7xl mx-auto rounded-full bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/12 shadow-[0_4px_20px_rgba(74,26,17,0.10)] px-4 sm:px-7 ${
                headerVisible ? "pointer-events-auto" : "pointer-events-none"
              }`
        }
      >
        <div
          className={`flex justify-between items-center ${
            isAdminRoute ? "h-16" : "py-1.5 sm:py-2"
          }`}
        >
          
          <div className={isAdminRoute ? "flex-shrink-0 lg:hidden" : "flex items-center flex-shrink-0"}>
            <Link href="/" className="flex items-center justify-center">
              {isAdminRoute ? (
                <Image
                  src="/Logo (3).png"
                  alt="Celestials Healing Logo"
                  width={120}
                  height={120}
                  unoptimized
                  className="object-contain align-middle block h-12 w-12"
                  priority
                />
              ) : (
                <span className="inline-flex items-center justify-center rounded-full bg-[#f6cf92]/65 border border-[#4a1a11]/25 p-1 shadow-xs transition-transform duration-300 hover:scale-105">
                  <Image
                    src="/Logo (3).png"
                    alt="Celestials Healing Logo"
                    width={54}
                    height={54}
                    className="object-contain align-middle block h-11 w-11 sm:h-[54px] sm:w-[54px]"
                    priority
                  />
                </span>
              )}
            </Link>
            {!isAdminRoute && (
              <span
                className="md:hidden ml-3 text-base font-bold text-[#4a1a11] tracking-tight"
                style={{ fontFamily: 'Playfair Display' }}
              >
                Celestials Healing
              </span>
            )}
          </div>
          {isAdminRoute && <div className="hidden lg:block lg:w-6" aria-hidden="true" />}

          <div className="hidden md:flex items-center space-x-3">
            {/* Offerings Dropdown */}
            <div className="relative" ref={offeringsRef}>
              <button
                type="button"
                className={`flex items-center font-semibold gap-1 px-3 py-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                  isAdminRoute
                    ? "text-sm font-medium text-[#2c2c2c] hover:bg-[#fae3be]/60 hover:text-[#4a1a11]"
                    : "text-base text-[#4a1a11] hover:bg-[#f6cf92]/45 hover:text-[#32120b] hover:-translate-y-0.5"
                }`}
                onClick={() => toggleDropdown("offerings")}
              >
                Offerings
                <ChevronDown 
                  size={16} 
                  className={`transform transition-transform duration-300 ${
                    isDropdownOpen === "offerings" ? "rotate-180" : ""
                  }`}
                />
              </button>
              
              <div
                className={`absolute left-0 mt-3 w-56 rounded-xl border border-[#4A1A11]/15 bg-gradient-to-b from-[#fdf5e9] to-white shadow-xl py-2 transition-all duration-200 ${
                  isDropdownOpen === "offerings"
                    ? "opacity-100 translate-y-0 pointer-events-auto"
                    : "opacity-0 -translate-y-2 pointer-events-none"
                }`}
              >
                <Link
                  href="/courses"
                  prefetch={false}
                  onClick={closeAllDropdowns}
                  className="block px-5 py-2.5 text-base font-semibold text-[#4A1A11] hover:bg-[#f6cf92]/40 hover:text-[#32120b] transition-colors"
                  style={{ fontFamily: 'Playfair Display' }}
                >
                  Reiki Healing
                </Link>
                <Link
                  href="/Yoga"
                  prefetch={false}
                  onClick={closeAllDropdowns}
                  className="block px-5 py-2.5 text-base font-semibold text-[#4A1A11] hover:bg-[#f6cf92]/40 hover:text-[#32120b] transition-colors"
                  style={{ fontFamily: 'Playfair Display' }}
                >
                  Yoga & Meditation
                </Link>
                <Link
                  href="/Astrology"
                  prefetch={false}
                  onClick={closeAllDropdowns}
                  className="block px-5 py-2.5 text-base font-semibold text-[#4A1A11] hover:bg-[#f6cf92]/40 hover:text-[#32120b] transition-colors"
                  style={{ fontFamily: 'Playfair Display' }}
                >
                  Astrology
                </Link>
              </div>
            </div>

            {/* About Us Link */}
            <Link
              href="/about"
              onClick={closeAllDropdowns}
              className={`font-semibold px-3 py-1.5 rounded-full transition-all duration-200 ${
                isAdminRoute
                  ? "text-sm font-medium text-[#2c2c2c] hover:bg-[#fae3be]/60 hover:text-[#4a1a11]"
                  : "text-base text-[#4a1a11] hover:bg-[#f6cf92]/45 hover:text-[#32120b] hover:-translate-y-0.5"
              }`}
            >
              About Us
            </Link>

            {/* Contact Us Link */}
            <Link
              href="/ContactUs"
              onClick={closeAllDropdowns}
              className={`font-semibold px-3 py-1.5 rounded-full transition-all duration-200 ${
                isAdminRoute
                  ? "text-sm font-medium text-[#2c2c2c] hover:bg-[#fae3be]/60 hover:text-[#4a1a11]"
                  : "text-base text-[#4a1a11] hover:bg-[#f6cf92]/45 hover:text-[#32120b] hover:-translate-y-0.5"
              }`}
            >
              Contact Us
            </Link>
          </div>

          {/* Desktop Action Buttons */}
          <div className="hidden md:flex items-center space-x-3">
            {isLoggedIn && !isLoading && (
              <span
                className={
                  isAdminRoute
                    ? "text-sm font-medium tracking-wide text-[#494949] pr-2 mr-1 whitespace-nowrap"
                    : "text-sm font-medium tracking-wide text-[#4a1a11] pr-2 mr-1 whitespace-nowrap"
                }
              >
                Hi, <span className="font-semibold">{user?.firstName}</span>!
              </span>
            )}

            {isAdmin && (
              <Link href="/admin" prefetch={false}>
                <button
                  className={
                    isAdminRoute
                      ? "inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-sm font-medium border border-[#4a1a11]/45 bg-[#fae3be] text-[#2c2c2c] rounded-lg hover:bg-[#fdf5e9] hover:-translate-y-0.5 hover:shadow-sm transition-all duration-200 cursor-pointer"
                      : "inline-flex items-center gap-1.5 whitespace-nowrap px-4 py-1.5 text-sm font-semibold italic border border-[#4a1a11]/55 bg-[#fdf5e9] text-[#4a1a11] rounded-xl hover:bg-[#f6cf92]/55 hover:border-[#4a1a11] hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 cursor-pointer"
                  }
                >
                  <ShieldCheck className="h-4 w-4 text-[#4a1a11]" aria-hidden="true" />
                  Admin
                </button>
              </Link>
            )}

            {isAdmin && isAdminRoute && (
              <Link href="/">
                <button
                  type="button"
                  title="Go to public website"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-1.5 text-sm font-medium border border-[#4a1a11]/45 bg-[#fae3be] text-[#2c2c2c] rounded-lg hover:bg-[#fdf5e9] hover:-translate-y-0.5 hover:shadow-sm transition-all duration-200 cursor-pointer"
                >
                  <Home className="h-4 w-4 text-[#4a1a11]" aria-hidden="true" />
                  Website
                </button>
              </Link>
            )}
            
            {isLoading ? (
              <button 
                disabled
                className={
                  isAdminRoute
                    ? "px-4 py-1.5 text-sm bg-[#4a1a11]/30 text-[#4a1a11]/70 rounded-lg cursor-not-allowed"
                    : "px-4 py-1.5 text-sm bg-[#4a1a11]/30 text-[#4a1a11]/70 rounded-xl cursor-not-allowed"
                }
              >
                Loading...
              </button>
            ) : isLoggedIn ? (
              <button 
                type="button"
                onClick={requestLogout}
                disabled={isLoggingOut}
                className={
                  isAdminRoute
                    ? "inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium bg-[#541b0c] text-white rounded-lg hover:bg-[#38150e] hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 shadow-xs disabled:opacity-60 cursor-pointer"
                    : "inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-semibold italic bg-[#4a1708] text-white rounded-xl hover:bg-[#38150e] hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 shadow-xs disabled:opacity-60 cursor-pointer"
                }
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Logout
              </button>
            ) : (
              <Link href="/login">
                <button
                  className={
                    isAdminRoute
                      ? "px-4 py-1.5 text-sm font-medium bg-[#541b0c] text-white rounded-lg hover:bg-[#38150e] hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 cursor-pointer"
                      : "px-5 py-1.5 text-sm font-semibold bg-[#4a1708] text-white rounded-xl hover:bg-[#38150e] hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 shadow-xs cursor-pointer"
                  }
                >
                  Login
                </button>
              </Link>
            )}
          </div>

          {/* Mobile menu button */}
          <div className="md:hidden">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={isMobileMenuOpen}
              className={
                isAdminRoute
                  ? "p-2 rounded-md text-[#4a1a11] hover:bg-[#4a1a11]/10 transition-colors"
                  : "p-2 rounded-full text-[#4a1a11] hover:bg-[#4a1a11]/10 transition-colors"
              }
            >
              {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      {isMobileMenuOpen && (
        <div
          className={
            isAdminRoute
              ? "md:hidden border-t border-gray-200 shadow-lg bg-gradient-to-b from-white to-[#fef9f3]"
              : "md:hidden pointer-events-auto max-w-7xl mx-auto mt-2 rounded-2xl border border-[#4a1a11]/15 shadow-lg bg-gradient-to-b from-[#fdf5e9] to-white"
          }
        >
          <div className="px-5 py-4 space-y-3">
            {isLoggedIn && !isLoading && (
              <div className="text-sm font-medium tracking-wide text-[#4a1a11] py-2 border-b border-[#4a1a11]/15">
                Hi, <span className="font-semibold">{user?.firstName}</span>!
              </div>
            )}

            <Link href="/" className="block text-base font-semibold text-[#4a1a11] py-2 border-b border-[#4a1a11]/10" onClick={closeMobileMenu}>
              Home Page
            </Link>
            <Link href="/about" className="block text-base font-semibold text-[#4a1a11] py-2 border-b border-[#4a1a11]/10" onClick={closeMobileMenu}>
              About Us
            </Link>
            <Link href="/ContactUs" className="block text-base font-semibold text-[#4a1a11] py-2 border-b border-[#4a1a11]/10" onClick={closeMobileMenu}>
              Contact Us
            </Link>
            <Link href="/courses" prefetch={false} className="block text-base font-semibold text-[#4a1a11] py-2 border-b border-[#4a1a11]/10" onClick={closeMobileMenu}>
              Reiki
            </Link>
            <Link href="/Astrology" prefetch={false} className="block text-base font-semibold text-[#4a1a11] py-2 border-b border-[#4a1a11]/10" onClick={closeMobileMenu}>
              Astrology
            </Link>
            <Link href="/Yoga" prefetch={false} className="block text-base font-semibold text-[#4a1a11] py-2 border-b border-[#4a1a11]/10" onClick={closeMobileMenu}>
              Yoga
            </Link>

            <div className="pt-3 space-y-2.5">
              {isAdmin && (
                <Link href="/admin" prefetch={false} className="block w-full">
                  <button
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-[#4a1a11]/55 bg-[#fdf5e9] text-[#4a1a11] font-semibold italic rounded-xl hover:bg-[#f6cf92]/45 transition-colors"
                    onClick={closeMobileMenu}
                  >
                    <ShieldCheck className="h-4 w-4 text-[#4a1a11]" aria-hidden="true" />
                    Admin
                  </button>
                </Link>
              )}

              {isAdmin && isAdminRoute && (
                <Link href="/" className="block w-full">
                  <button
                    type="button"
                    onClick={closeMobileMenu}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-[#4a1a11]/45 bg-[#fae3be] text-[#2c2c2c] font-medium rounded-xl hover:bg-[#fdf5e9] transition-colors"
                  >
                    <Home className="h-4 w-4 text-[#4a1a11]" aria-hidden="true" />
                    Website
                  </button>
                </Link>
              )}
              
              {isLoading ? (
                <button disabled className="w-full px-4 py-2.5 bg-[#4a1a11]/30 text-[#4a1a11]/70 rounded-xl cursor-not-allowed">
                  Loading...
                </button>
              ) : isLoggedIn ? (
                <button
                  type="button"
                  onClick={() => { closeMobileMenu(); requestLogout(); }}
                  disabled={isLoggingOut}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#4a1708] text-white font-semibold italic rounded-xl hover:bg-[#38150e] transition-colors disabled:opacity-60"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Logout
                </button>
              ) : (
                <Link href="/login" className="block w-full">
                  <button onClick={closeMobileMenu} className="w-full px-4 py-2.5 bg-[#4a1708] text-white font-semibold rounded-xl hover:bg-[#38150e] transition-colors">
                    Login
                  </button>
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>

    {/* Render Logout Confirmation Dialog outside pointer-events-none navbar wrapper */}
    <ConfirmDialog
      open={isLogoutConfirmOpen}
      title="Are you sure?"
      description="Are you sure you want to log out?"
      confirmLabel="Yes, Logout"
      confirmTone="primary"
      busy={isLoggingOut}
      onConfirm={handleConfirmLogout}
      onCancel={handleCancelLogout}
    />
    </>
  );
};

export default Navbar;