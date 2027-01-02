'use client'
import React, { useState } from 'react';
import Link from 'next/link';
import { Star, Award, Heart, Zap, Moon, Calendar, Compass, Sparkles } from 'lucide-react';
import PublicServiceCard from '../components/PublicServiceCard';
import WaveBackdrop from '../components/WaveBackdrop';
import Reveal from '../components/Reveal';
import {
  groupPublicServicesBySubcategory,
  type PublicServiceCardItem,
  type PublicServicesLoadResult,
} from '@/lib/public-services-shared';

const ASTROLOGY_SUBCATEGORY_ICONS: Record<string, React.ReactNode> = {
  'Core Consultations': <Star className="w-6 h-6" />,
  'Specialized Astrology Services': <Moon className="w-6 h-6" />,
  'Digital Services': <Zap className="w-6 h-6" />,
  'Spiritual & Related Services': <Heart className="w-6 h-6" />,
  'Premium & Membership Services': <Award className="w-6 h-6" />,
};

const EMPTY_ASTROLOGY_DATA: PublicServicesLoadResult = {
  category: 'Astrology',
  services: [],
  ok: true,
  errorMessage: null,
};

export default function AstrologyServicesShowcase({
  initialData = EMPTY_ASTROLOGY_DATA,
  initialSubcategory,
}: {
  initialData?: PublicServicesLoadResult;
  initialSubcategory?: string;
}) {
  const grouped = groupPublicServicesBySubcategory('Astrology', initialData.services);
  const subcategoryTabs = Array.from(grouped.keys());
  const defaultTab = subcategoryTabs[0] ?? 'Core Consultations';
  const resolvedInitialTab =
    initialSubcategory && grouped.has(initialSubcategory) ? initialSubcategory : defaultTab;

  const [selectedCategory, setSelectedCategory] = useState<string>(resolvedInitialTab);
  const activeCategory = grouped.has(selectedCategory)
    ? selectedCategory
    : defaultTab;
  const activeServices: PublicServiceCardItem[] = grouped.get(activeCategory) ?? [];

  const CategoryButton = ({
    title,
    icon,
    isActive,
  }: {
    title: string;
    icon: React.ReactNode;
    isActive: boolean;
  }) => (
    <button
      onClick={() => setSelectedCategory(title)}
      className={`flex items-center gap-2.5 px-5 py-3 rounded-full text-sm sm:text-base font-semibold transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer ${isActive
        ? 'bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white shadow-[0_8px_20px_-6px_rgba(74,26,17,0.4)]'
        : 'bg-[#fdf5e9]/90 text-[#4a1a11] border border-[#4a1a11]/15 hover:bg-[#fdf5e9] shadow-xs'
        }`}
    >
      {icon}
      <span>{title}</span>
    </button>
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#fbe8cb] via-[#fdf5e9] to-[#fbe8cb] pt-8 pb-28 sm:pb-32 relative overflow-hidden">
      <WaveBackdrop variant="flowB" bottomColor="#fdf5e9" />

      <div className="relative z-10 container mx-auto px-5 sm:px-6 py-12">
        {/* Centered Lotus Divider */}
        <div className="flex items-center justify-center gap-4 w-full max-w-md mx-auto mb-3" aria-hidden="true">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
          <svg viewBox="0 0 64 36" className="h-7 w-12 shrink-0 text-[#cf985c]">
            <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
            <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
            <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
            <path d="M12 16 C15 24, 21 29, 29 32 C24 24, 19 19, 12 16 Z" fill="currentColor" fillOpacity="0.7" />
            <path d="M52 16 C45 19, 40 24, 35 32 C43 29, 49 24, 52 16 Z" fill="currentColor" fillOpacity="0.7" />
          </svg>
          <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
        </div>

        {/* Header */}
        <Reveal variant="fadeUp">
          <div className="text-center mb-14">
            <h2
              className="text-4xl sm:text-5xl md:text-6xl font-bold text-[#4a1a11] mb-5 leading-tight tracking-tight"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Unlock Your{' '}
              <span className="block italic text-[#541b0c]">
                Astrological Wisdom
              </span>
            </h2>
            <p className="text-base sm:text-lg text-[#4a1a11]/90 max-w-3xl mx-auto leading-relaxed">
              Discover the secrets of your destiny through ancient wisdom and modern astrological practices.
              Our comprehensive services guide you through life&apos;s journey with celestial insights.
            </p>

          </div>

          {/* Category Navigation */}
          <div className="flex flex-wrap justify-center gap-3 sm:gap-4 mb-12">
            {subcategoryTabs.map((subTitle) => (
              <CategoryButton
                key={subTitle}
                title={subTitle}
                icon={ASTROLOGY_SUBCATEGORY_ICONS[subTitle] ?? <Sparkles className="w-6 h-6" />}
                isActive={activeCategory === subTitle}
              />
            ))}
          </div>
        </Reveal>

        {/* Services Grid / Safe Empty & Error States */}
        {!initialData.ok ? (
          <div
            role="alert"
            className="mx-auto mb-16 max-w-2xl rounded-2xl border border-[#4a1a11]/15 bg-[#fdf5e9]/95 p-8 text-center shadow-sm"
          >
            <p className="text-base font-semibold text-[#4a1a11]">
              {initialData.errorMessage || 'Unable to load Astrology services right now.'}
            </p>
            <div className="mt-4">
              <Link
                href="/ContactUs"
                className="inline-flex items-center justify-center rounded-full bg-gradient-to-r from-[#541b0c] to-[#3d1308] px-6 py-2.5 text-sm font-semibold text-white shadow-md transition hover:shadow-lg"
              >
                Contact Us
              </Link>
            </div>
          </div>
        ) : activeServices.length === 0 ? (
          <div className="mx-auto mb-16 max-w-2xl rounded-2xl border border-[#4a1a11]/15 bg-[#fdf5e9]/95 p-8 text-center shadow-sm">
            <p className="text-base font-medium text-[#4a1a11]/85">
              No active Astrology services are currently listed under {activeCategory}.
            </p>
          </div>
        ) : (
          <div
            key={activeCategory}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7 mb-16 animate-celestial-tab-switch"
          >
            {activeServices.map((service, index) => (
              <PublicServiceCard key={service._id} service={service} index={index} />
            ))}
          </div>
        )}

        {/* Special Features Section */}
        <Reveal variant="scaleIn">
          <div className="bg-[#fdf5e9]/90 backdrop-blur-sm border border-[#4a1a11]/12 rounded-3xl p-8 md:p-10 text-center mb-16 shadow-md">
            <h2
              className="text-3xl font-bold italic text-[#4a1a11] mb-8"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Why Choose Celestials Astrology?
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 text-[#4a1a11]">
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Star className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Expert Astrologers</h3>
                <p className="text-sm text-[#4a1a11]/85">Certified practitioners with decades of experience in Vedic and Western astrology</p>
              </div>
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Moon className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Ancient Wisdom</h3>
                <p className="text-sm text-[#4a1a11]/85">Traditional knowledge combined with modern interpretation techniques</p>
              </div>
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Compass className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Personalized Guidance</h3>
                <p className="text-sm text-[#4a1a11]/85">Customized readings tailored to your unique birth chart and life circumstances</p>
              </div>
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Calendar className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Comprehensive Services</h3>
                <p className="text-sm text-[#4a1a11]/85">From basic readings to specialized consultations for all aspects of life</p>
              </div>
            </div>
          </div>
        </Reveal>

        {/* CTA Section */}
        <Reveal variant="fadeUp" delay={100}>
          <div className="text-center mt-14">
            <h2
              className="text-3xl font-bold italic text-[#4a1a11] mb-4"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Ready to Discover Your Destiny?
            </h2>
            <p className="text-[#4a1a11]/90 mb-6 max-w-2xl mx-auto">
              Begin your journey of self-discovery with our expert astrologers.
              Book your consultation today and unlock the mysteries of your cosmic path.
            </p>

          </div>
        </Reveal>
      </div>

      {/* Animations */}
      <style jsx>{`
        .fade-in-up {
          opacity: 0;
          transform: translateY(30px);
          animation: fadeInUp 1s ease-out forwards;
        }

        @keyframes fadeInUp {
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes serviceCardReveal {
          from {
            opacity: 0;
            transform: translateY(22px) scale(0.985);
            filter: blur(3px);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
            filter: blur(0);
          }
        }

        .service-card {
          opacity: 0;
          transform: translateY(22px) scale(0.985);
          animation: serviceCardReveal 1.1s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }

        @media (prefers-reduced-motion: reduce) {
          .service-card,
          .fade-in-up,
          .animate-pulse,
          .animate-float {
            opacity: 1;
            transform: none;
            filter: none;
            animation: none !important;
          }
        }

        .hover\\:scale-102:hover {
          transform: scale(1.02);
        }

        .animate-pulse {
          animation: pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }

        @keyframes pulse {
          0%, 100% {
            opacity: 0.1;
          }
          50% {
            opacity: 0.2;
          }
        }

        @keyframes float {
          0%, 100% {
            transform: translateY(0px);
          }
          50% {
            transform: translateY(-20px);
          }
        }

        .animate-float {
          animation: float 6s ease-in-out infinite;
        }

        /* Twinkling stars effect */
        @keyframes twinkle {
          0%, 100% { opacity: 0.2; }
          50% { opacity: 1; }
        }
      `}</style>
    </div>
  );
}