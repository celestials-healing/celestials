'use client';

import { Pencil, Power, Trash2 } from 'lucide-react';
import type { ServiceItem } from '@/lib/services-shared';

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
  const thumbnailUrl = service.imageUrls?.[0];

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
            {service.isActive ? 'Active' : 'Inactive'}
          </span>

          <span className="truncate text-xs font-medium text-[#494949]">
            {service.category} → {service.subcategory}
          </span>
        </div>

        <div className="mb-3 flex items-center gap-3">
          {thumbnailUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnailUrl}
              alt={service.title || 'Service image'}
              className="h-14 w-14 shrink-0 rounded-full border border-[#f6cf92] object-cover"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 text-[11px] font-semibold text-[#541b0c]">
              No Image
            </div>
          )}

          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-bold text-[#2c2c2c]">
              {service.title}
            </h3>
            <p className="mt-0.5 text-sm font-semibold text-[#541b0c]">
              ₹{service.price.toLocaleString('en-IN')}
            </p>
          </div>
        </div>

        <p className="mb-4 line-clamp-2 text-xs text-[#494949]">
          {service.description || 'No description provided.'}
        </p>
      </div>

      <div className="mt-auto flex items-center justify-end gap-1.5 border-t border-[#4a1a11]/10 pt-2.5">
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
          title={service.isActive ? 'Deactivate Service' : 'Activate Service'}
          aria-label={
            service.isActive ? `Deactivate ${service.title}` : `Activate ${service.title}`
          }
          className={`inline-flex items-center justify-center rounded-full p-1.5 transition disabled:cursor-not-allowed disabled:opacity-50 ${
            service.isActive
              ? 'text-amber-700 hover:bg-amber-100'
              : 'text-emerald-700 hover:bg-emerald-100'
          }`}
        >
          <Power className="h-5 w-5" aria-hidden="true" />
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
  );
}
