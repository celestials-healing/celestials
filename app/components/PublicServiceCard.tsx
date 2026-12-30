'use client';

import React from 'react';
import { Clock, Star } from 'lucide-react';
import { useRouter } from 'next/navigation';
import CheckoutButton from './CheckoutButton';
import {
  resolvePublicServiceCtaAction,
  type PublicServiceCardItem,
} from '@/lib/public-services-shared';

interface PublicServiceCardProps {
  service: PublicServiceCardItem;
  index: number;
}

export default function PublicServiceCard({
  service,
  index,
}: PublicServiceCardProps) {
  const router = useRouter();
  const cta = resolvePublicServiceCtaAction(service);
  const priceSizeClass =
    service.category === 'Yoga' && service.pricingMode !== 'fixed'
      ? 'text-xl'
      : 'text-2xl';

  return (
    <div
      className="flex flex-col justify-between bg-[#fdf5e9]/95 backdrop-blur-sm rounded-2xl p-6 border border-[#4a1a11]/12 shadow-[0_12px_28px_-10px_rgba(74,26,17,0.14)] hover:shadow-[0_18px_36px_-10px_rgba(74,26,17,0.24)] transition-all duration-500 hover:-translate-y-1.5 service-card"
      style={{ animationDelay: `${index * 0.1}s` }}
    >
      <div>
        <div className="flex justify-between items-start mb-4">
          <div className="flex-1">
            <h3
              className="text-xl font-bold text-[#4a1a11] mb-2"
              style={{ fontFamily: 'Playfair Display' }}
            >
              {service.title}
            </h3>
            <p className="text-[#4a1a11]/85 text-sm leading-relaxed mb-3">
              {service.description}
            </p>
          </div>
          <div className="text-right ml-4 shrink-0">
            <div
              className={`${priceSizeClass} font-bold text-[#541b0c]`}
              style={{ fontFamily: 'Playfair Display' }}
            >
              {service.displayPrice}
            </div>
            {service.duration && (
              <div className="text-xs text-[#4a1a11]/75">{service.duration}</div>
            )}
          </div>
        </div>

        {(service.level || service.duration) && (
          <div className="flex items-center gap-4 mb-4">
            {service.level && (
              <span className="inline-flex items-center gap-1 px-3 py-1 bg-[#f6cf92]/45 text-[#4a1a11] rounded-full text-xs font-medium">
                <Star className="w-3 h-3 text-[#541b0c]" />
                {service.level}
              </span>
            )}
            {service.duration && (
              <span className="inline-flex items-center gap-1 text-[#4a1a11]/80 text-xs">
                <Clock className="w-3 h-3" />
                {service.duration}
              </span>
            )}
          </div>
        )}

        {service.features.length > 0 && (
          <div className="space-y-2 mb-6">
            {service.features.map((feature, idx) => (
              <div
                key={`${service._id}-feat-${idx}`}
                className="flex items-center gap-2 text-sm text-[#4a1a11]/90"
              >
                <div className="w-1.5 h-1.5 bg-[#cf985c] rounded-full shrink-0" />
                <span>{feature}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div
        className={`w-full py-3 text-center font-semibold rounded-full transition-all duration-300 ${
          cta.kind === 'coming_soon'
            ? 'bg-[#f6cf92]/40 text-[#4a1a11]/70 cursor-not-allowed'
            : 'bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white shadow-md hover:shadow-lg hover:-translate-y-0.5'
        }`}
      >
        {cta.kind === 'checkout' ? (
          <CheckoutButton itemType={cta.itemType} itemId={cta.itemId} />
        ) : cta.kind === 'coming_soon' ? (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="w-full font-semibold cursor-not-allowed"
          >
            Coming Soon
          </button>
        ) : (
          <button
            type="button"
            className="w-full font-semibold cursor-pointer"
            onClick={() => router.push('/ContactUs')}
          >
            Contact for Details
          </button>
        )}
      </div>
    </div>
  );
}
