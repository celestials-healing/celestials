"use client";

import Image from "next/image";
import Link from "next/link";
import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import { Product } from "../../types/product";
import { getProductDisplayPrice } from "@/lib/pricing";

type Props = {
  product: Product;
  busy?: boolean;
  onEdit: (product: Product) => void;
  onArchive?: (product: Product) => void;
  onRestore?: (product: Product) => void;
  onDelete?: (product: Product) => void;
};

const ProductCard = ({
  product,
  busy = false,
  onEdit,
  onArchive,
  onRestore,
  onDelete,
}: Props) => {
  const isArchived = product.isArchived === true;
  const displayPricing = getProductDisplayPrice(product);
  const thumbnailUrl = product.imageUrls?.[0];

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-md transition hover:shadow-xl ${
        isArchived ? "border-amber-300 bg-amber-50/40" : "border-[#4A1A11]/15"
      }`}
    >
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              isArchived
                ? "border border-amber-300 bg-amber-100 text-amber-800"
                : "border border-emerald-300 bg-emerald-100 text-emerald-800"
            }`}
          >
            {isArchived ? "Archived" : "Published"}
          </span>

          {displayPricing.isOnSale && (
            <span className="rounded-full bg-[#4A1A11] px-2 py-0.5 text-[11px] font-semibold text-white">
              On Sale
            </span>
          )}
        </div>

        {thumbnailUrl ? (
          isArchived ? (
            <Image
              src={thumbnailUrl}
              alt={product.name || "Product image"}
              width={400}
              height={192}
              unoptimized
              className="mb-4 h-48 w-full rounded-xl object-cover"
            />
          ) : (
            <Link href={`/products/${product._id}`}>
              <Image
                src={thumbnailUrl}
                alt={product.name || "Product image"}
                width={400}
                height={192}
                unoptimized
                className="mb-4 h-48 w-full rounded-xl object-cover"
              />
            </Link>
          )
        ) : (
          <div className="mb-4 flex h-48 w-full items-center justify-center rounded-xl bg-[#f6cf92]/35 text-sm font-medium text-[#4A1A11]">
            No Image
          </div>
        )}

        <h2 className="text-lg font-semibold text-[#4A1A11]">
          {isArchived ? (
            product.name
          ) : (
            <Link href={`/products/${product._id}`} className="hover:underline">
              {product.name}
            </Link>
          )}
        </h2>

        {product.fields && product.fields.length > 0 && (
          <p className="mt-0.5 text-xs text-[#4D5557]">{product.fields.join(", ")}</p>
        )}

        <div className="mt-1 mb-3 flex items-center gap-2 font-medium">
          {displayPricing.isOnSale && displayPricing.originalPrice !== null && (
            <span className="text-sm text-gray-500 line-through">
              ₹{displayPricing.originalPrice}
            </span>
          )}
          <span className="text-[#4A1A11]">
            {displayPricing.sellingPrice !== null
              ? `₹${displayPricing.sellingPrice}`
              : "Price unavailable"}
          </span>
        </div>
      </div>

      <div className="mt-auto flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={() => onEdit(product)}
          disabled={busy}
          title="Edit"
          aria-label={`Edit ${product.name}`}
          className="inline-flex items-center justify-center rounded-full p-1.5 text-[#4A1A11] transition hover:bg-[#4A1A11]/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Pencil className="h-5 w-5" aria-hidden="true" />
        </button>

        {!isArchived && onArchive && (
          <button
            type="button"
            onClick={() => onArchive(product)}
            disabled={busy}
            title="Archive"
            aria-label={`Archive ${product.name}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-amber-700 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Archive className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        {isArchived && onRestore && (
          <button
            type="button"
            onClick={() => onRestore(product)}
            disabled={busy}
            title="Restore"
            aria-label={`Restore ${product.name}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArchiveRestore className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(product)}
            disabled={busy}
            title="Delete"
            aria-label={`Delete ${product.name}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};

export default ProductCard;
