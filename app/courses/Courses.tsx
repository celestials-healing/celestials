'use client'
import React, { useState } from 'react';
import { Star, Clock, Award, Heart, Zap, Sun, Sparkles, Waves, Leaf } from 'lucide-react';
import CheckoutButton from '../components/CheckoutButton';
import WaveBackdrop from '../components/WaveBackdrop';
import Reveal from '../components/Reveal';
import { useRouter } from "next/navigation"; // add this at top of file
import { REIKI_SERVICE_CATALOG, type CatalogServiceInput } from '@/lib/service-catalog';

type Service = CatalogServiceInput;

interface Category {
  title: string;
  icon: React.ReactNode;
  services: readonly Service[];
}

interface ServiceCategories {
  [key: string]: Category;
}

const REIKI_CATEGORY_ICONS: Record<string, React.ReactNode> = {
  training: <Award className="w-6 h-6" />,
  healing: <Heart className="w-6 h-6" />,
  holistic: <Leaf className="w-6 h-6" />,
  specialized: <Sparkles className="w-6 h-6" />,
  digital: <Zap className="w-6 h-6" />,
};

export default function ReikiServicesShowcase() {
  const router = useRouter();

  const [activeCategory, setActiveCategory] = useState<string>('training');

  const serviceCategories: ServiceCategories = Object.fromEntries(
    Object.entries(REIKI_SERVICE_CATALOG).map(([key, category]) => [
      key,
      {
        title: category.title,
        icon: REIKI_CATEGORY_ICONS[key],
        services: category.services,
      },
    ])
  );

  const CategoryButton = ({ categoryKey, category, isActive }: {
    categoryKey: string;
    category: Category;
    isActive: boolean;
  }) => (
    <button
      onClick={() => setActiveCategory(categoryKey)}
      className={`flex items-center gap-2.5 px-5 py-3 rounded-full text-sm sm:text-base font-semibold transition-all duration-300 cursor-pointer ${isActive
        ? 'bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white shadow-[0_8px_20px_-6px_rgba(74,26,17,0.4)]'
        : 'bg-[#fdf5e9]/90 text-[#4a1a11] border border-[#4a1a11]/15 hover:bg-[#fdf5e9] shadow-xs'
        }`}
    >
      {category.icon}
      <span>{category.title}</span>
    </button>
  );

  const ServiceCard = ({ service, index }: { service: Service; index: number }) => (
    <div
      className="flex flex-col justify-between bg-[#fdf5e9]/95 backdrop-blur-sm rounded-2xl p-6 border border-[#4a1a11]/12 shadow-[0_12px_28px_-10px_rgba(74,26,17,0.14)] hover:shadow-[0_18px_36px_-10px_rgba(74,26,17,0.24)] transition-all duration-500 hover:-translate-y-1.5 service-card"
      style={{ animationDelay: `${index * 0.1}s` }}
    >
      <div>
        <div className="flex justify-between items-start mb-4">
          <div className="flex-1">
            <h3 className="text-xl font-bold text-[#4a1a11] mb-2" style={{ fontFamily: 'Playfair Display' }}>
              {service.name}
            </h3>
            <p className="text-[#4a1a11]/85 text-sm leading-relaxed mb-3">{service.description}</p>
          </div>
          <div className="text-right ml-4 shrink-0">
            <div className="text-2xl font-bold text-[#541b0c]" style={{ fontFamily: 'Playfair Display' }}>
              {service.displayPrice}
            </div>
            <div className="text-xs text-[#4a1a11]/75">{service.duration}</div>
          </div>
        </div>

        <div className="flex items-center gap-4 mb-4">
          <span className="inline-flex items-center gap-1 px-3 py-1 bg-[#f6cf92]/45 text-[#4a1a11] rounded-full text-xs font-medium">
            <Star className="w-3 h-3 text-[#541b0c]" />
            {service.level}
          </span>
          <span className="inline-flex items-center gap-1 text-[#4a1a11]/80 text-xs">
            <Clock className="w-3 h-3" />
            {service.duration}
          </span>
        </div>

        <div className="space-y-2 mb-6">
          {service.features.map((feature, idx) => (
            <div key={idx} className="flex items-center gap-2 text-sm text-[#4a1a11]/90">
              <div className="w-1.5 h-1.5 bg-[#cf985c] rounded-full shrink-0"></div>
              {feature}
            </div>
          ))}
        </div>
      </div>

      <div
        className={`w-full py-3 text-center font-semibold rounded-full transition-all duration-300 ${service.displayPrice === "Coming Soon" && service.price <= 0
          ? "bg-[#f6cf92]/40 text-[#4a1a11]/70 cursor-not-allowed"
          : "bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white shadow-md hover:shadow-lg hover:-translate-y-0.5"
          }`}
      >
        {service.price > 0 ? (
          <CheckoutButton itemType="reiki-service" itemId={service.id} />
        ) : (
          <button
            className="w-full font-semibold cursor-pointer"
            onClick={() =>
              service.displayPrice === "Coming Soon"
                ? null
                : router.push("/ContactUs") // 👈 redirects to contact page
            }
          >
            {service.displayPrice === "Coming Soon" ? "Coming Soon" : "Contact for Details"}
          </button>
        )}
      </div>

    </div>
  );

  return (
    <div id="reiki-services" className="min-h-screen bg-gradient-to-b from-[#fbe8cb] via-[#fdf5e9] to-[#fbe8cb] pt-8 pb-28 sm:pb-32 relative overflow-hidden">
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
            <h1
              className="text-4xl sm:text-5xl md:text-6xl font-bold text-[#4a1a11] mb-5 leading-tight tracking-tight"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Transform Your Life{' '}
              <span className="block italic text-[#541b0c]">
                Through Reiki Healing
              </span>
            </h1>
            <p className="text-base sm:text-lg text-[#4a1a11]/90 max-w-3xl mx-auto leading-relaxed">
              Experience the ancient Japanese art of energy healing. Our comprehensive Reiki services
              offer transformation, balance, and deep healing for body, mind, and spirit.
            </p>
          </div>

          {/* Category Navigation */}
          <div className="flex flex-wrap justify-center gap-3 sm:gap-4 mb-12">
            {Object.entries(serviceCategories).map(([key, category]) => (
              <CategoryButton
                key={key}
                categoryKey={key}
                category={category}
                isActive={activeCategory === key}
              />
            ))}
          </div>
        </Reveal>

        {/* Services Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7 mb-16">
          {serviceCategories[activeCategory].services.map((service, index) => (
            <ServiceCard key={index} service={service} index={index} />
          ))}
        </div>

        {/* Special Features Section */}
        <Reveal variant="scaleIn">
          <div className="bg-[#fdf5e9]/90 backdrop-blur-sm border border-[#4a1a11]/12 rounded-3xl p-8 md:p-10 text-center mb-16 shadow-md">
            <h2
              className="text-3xl font-bold italic text-[#4a1a11] mb-8"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Why Choose Celestials Reiki Healing?
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 text-[#4a1a11]">
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Heart className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Certified Masters</h3>
                <p className="text-sm text-[#4a1a11]/85">Trained and attuned Reiki masters with years of healing experience</p>
              </div>
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Waves className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Energy Healing</h3>
                <p className="text-sm text-[#4a1a11]/85">Ancient Japanese technique for stress reduction and natural healing</p>
              </div>
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Holistic Approach</h3>
                <p className="text-sm text-[#4a1a11]/85">Healing for body, mind, and spirit through universal life force energy</p>
              </div>
              <div className="space-y-3">
                <div className="w-12 h-12 bg-[#f6cf92]/60 border border-[#4a1a11]/15 rounded-full flex items-center justify-center mx-auto">
                  <Sun className="w-6 h-6 text-[#541b0c]" />
                </div>
                <h3 className="font-semibold text-[#4a1a11]">Global Reach</h3>
                <p className="text-sm text-[#4a1a11]/85">In-person and distance healing available worldwide</p>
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
              Begin Your Healing Journey Today
            </h2>
            <p className="text-[#4a1a11]/90 mb-6 max-w-2xl mx-auto">
              Experience the transformative power of Reiki healing. Whether seeking training,
              personal healing, or spiritual growth, our certified masters are here to guide you.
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

        .service-card {
          opacity: 0;
          transform: translateY(30px);
          animation: fadeInUp 0.6s ease-out forwards;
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

        /* Energy flow effect */
        @keyframes flow {
          0%, 100% { opacity: 0.1; transform: translateX(0); }
          50% { opacity: 0.3; transform: translateX(10px); }
        }
      `}</style>
    </div>
  );
}