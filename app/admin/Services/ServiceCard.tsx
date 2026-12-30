'use client';

import { Archive, ArchiveRestore, ListChecks, Pencil, Star, Trash2 } from 'lucide-react';
import { type ServiceItem } from '@/lib/services-shared';

interface ServiceCardProps {
  service: ServiceItem;
  busy?: boolean;
  onEdit: (service: ServiceItem) => void;
  onToggleActive: (service: ServiceItem) => void;
  onDelete: (service: ServiceItem) => void;
}

export default function ServiceCard({
  service,
  busy = false,
  onEdit,
  onToggleActive,
  onDelete,
}: ServiceCardProps) {
  const durationText = service.duration.trim();
  const levelText = service.level.trim();
  const priceSizeClass =
    service.pricingMode !== 'fixed' ? 'text-xl' : 'text-2xl';

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl p-6 border shadow-[0_12px_28px_-10px_rgba(74,26,17,0.14)] hover:shadow-[0_18px_36px_-10px_rgba(74,26,17,0.24)] transition-all duration-500 hover:-translate-y-1.5 ${
        service.isActive
          ? 'border-[#4a1a11]/15 bg-white'
          : 'border-amber-300 bg-amber-50/60'
      }`}
    >
      <div>
        <div className="mb-4 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              service.isActive
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {service.isActive ? 'Active' : 'Archived'}
          </span>

          <span className="truncate text-xs font-medium text-[#4a1a11]/75">
            {service.category} → {service.subcategory}
          </span>
        </div>

        <div className="mb-4 flex items-start justify-between gap-4">
          <h3
            className="flex-1 text-xl font-bold text-[#4a1a11] leading-snug"
            style={{ fontFamily: 'Playfair Display' }}
          >
            {service.title}
          </h3>
          <div className="shrink-0 text-right">
            <div
              className={`${priceSizeClass} font-bold text-[#541b0c]`}
              style={{ fontFamily: 'Playfair Display' }}
            >
              {service.displayPrice}
            </div>
            {durationText && (
              <div className="text-xs text-[#4a1a11]/75">{durationText}</div>
            )}
          </div>
        </div>

        {levelText && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#f6cf92]/45 px-3 py-1 text-xs font-medium text-[#4a1a11]">
              <Star className="h-3 w-3 text-[#541b0c]" aria-hidden="true" />
              {levelText}
            </span>
          </div>
        )}

        <p className="mb-4 line-clamp-3 text-sm leading-relaxed text-[#4a1a11]/85">
          {service.description || 'No description provided.'}
        </p>
      </div>

      <div className="mt-auto">
        {service.features.length > 0 && (
          <div className="mb-4 rounded-xl border border-[#4a1a11]/10 bg-[#fdf5e9]/75 px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#541b0c]">
              <ListChecks className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {service.features.length}{' '}
                {service.features.length === 1 ? 'Highlight' : 'Highlights'}
              </span>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-[#4a1a11]/12 pt-3">
        <span className="text-xs font-medium text-[#4a1a11]/75">
          Order: {service.sortOrder}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onEdit(service)}
            disabled={busy}
            title="Edit Service"
            aria-label={`Edit ${service.title}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-[#541b0c] transition hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onToggleActive(service)}
            disabled={busy}
            title={service.isActive ? 'Archive Service' : 'Restore Service'}
            aria-label={
              service.isActive ? `Archive ${service.title}` : `Restore ${service.title}`
            }
            className={`inline-flex items-center justify-center rounded-full p-1.5 transition disabled:cursor-not-allowed disabled:opacity-50 ${
              service.isActive
                ? 'text-amber-700 hover:bg-amber-100'
                : 'text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            {service.isActive ? (
              <Archive className="h-5 w-5" aria-hidden="true" />
            ) : (
              <ArchiveRestore className="h-5 w-5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onDelete(service)}
            disabled={busy}
            title="Delete Service"
            aria-label={`Delete ${service.title}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        </div>
      </div>
    </div>
  );
}
