'use client';

import { Archive, ArchiveRestore, Clock, ListChecks, Pencil, Star, Trash2 } from 'lucide-react';
import { getServicePricingModeLabel, type ServiceItem } from '@/lib/services-shared';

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
  const pricingLabel = getServicePricingModeLabel(service.pricingMode);
  const previewFeatures = service.features.slice(0, 2);
  const extraFeatureCount = Math.max(0, service.features.length - previewFeatures.length);

  return (
    <div
      className={`flex flex-col justify-between rounded-xl border bg-white p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)] transition hover:shadow-[0_4px_14px_rgba(74,26,17,0.1)] ${
        service.isActive ? 'border-[#4a1a11]/15' : 'border-amber-300 bg-amber-50/35'
      }`}
    >
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
              service.isActive
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {service.isActive ? 'Active' : 'Archived'}
          </span>

          <span className="truncate text-xs font-medium text-[#494949]">
            {service.category} → {service.subcategory}
          </span>
        </div>

        <div className="mb-2.5 flex items-start justify-between gap-3">
          <h3 className="text-base font-bold text-[#2c2c2c] leading-snug">
            {service.title}
          </h3>
          <div className="shrink-0 text-right">
            <p className="text-sm font-bold text-[#541b0c]">{service.displayPrice}</p>
            <p className="text-[11px] font-medium text-[#494949]">{pricingLabel}</p>
          </div>
        </div>

        {(service.level || service.duration) && (
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            {service.level && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#f6cf92]/45 px-2.5 py-0.5 text-[11px] font-semibold text-[#4a1a11]">
                <Star className="h-3 w-3 text-[#541b0c]" aria-hidden="true" />
                {service.level}
              </span>
            )}
            {service.duration && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#494949]">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {service.duration}
              </span>
            )}
          </div>
        )}

        <p className="mb-3 line-clamp-2 text-xs leading-relaxed text-[#494949]">
          {service.description || 'No description provided.'}
        </p>

        {service.features.length > 0 && (
          <div className="mb-3 rounded-lg border border-[#4a1a11]/10 bg-[#fdf5e9]/60 px-2.5 py-2">
            <div className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-[#541b0c]">
              <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {service.features.length}{' '}
                {service.features.length === 1 ? 'Highlight' : 'Highlights'}
              </span>
            </div>
            <ul className="space-y-0.5">
              {previewFeatures.map((feat, idx) => (
                <li key={idx} className="flex items-center gap-1.5 text-[11px] text-[#2c2c2c]">
                  <span className="h-1 w-1 shrink-0 rounded-full bg-[#cf985c]" aria-hidden="true" />
                  <span className="truncate">{feat}</span>
                </li>
              ))}
              {extraFeatureCount > 0 && (
                <li className="text-[11px] font-medium text-[#494949]">
                  +{extraFeatureCount} more
                </li>
              )}
            </ul>
          </div>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[#4a1a11]/10 pt-2.5">
        <span className="text-[11px] font-medium text-[#494949]">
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
  );
}
