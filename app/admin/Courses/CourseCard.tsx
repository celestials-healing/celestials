"use client";

import Image from "next/image";
import Link from "next/link";
import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import { Product } from "../../types/product2";

type Props = {
  course: Product;
  busy?: boolean;
  onEdit: (course: Product) => void;
  onArchive?: (course: Product) => void;
  onRestore?: (course: Product) => void;
  onDelete?: (course: Product) => void;
};

const CourseCard = ({
  course,
  busy = false,
  onEdit,
  onArchive,
  onRestore,
  onDelete,
}: Props) => {
  const isArchived = course.isArchived === true;
  const thumbnailUrl = course.imageUrls?.[0];
  const hasDiscount =
    typeof course.originalPrice === "number" &&
    typeof course.discountedPrice === "number" &&
    course.discountedPrice < course.originalPrice;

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
                ? "bg-amber-100 text-amber-800 border border-amber-300"
                : "bg-emerald-100 text-emerald-800 border border-emerald-300"
            }`}
          >
            {isArchived ? "Archived" : "Published"}
          </span>

          {course.fields && course.fields.length > 0 && (
            <span className="truncate text-xs font-medium text-[#4D5557]">
              {course.fields.join(", ")}
            </span>
          )}
        </div>

        <div className="mb-3 flex items-center gap-3">
          {thumbnailUrl ? (
            <Image
              src={thumbnailUrl}
              alt={course.title || "Course image"}
              width={64}
              height={64}
              unoptimized
              className="h-16 w-16 shrink-0 rounded-full border border-[#4A1A11]/20 object-cover"
            />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-[#4A1A11]/20 bg-[#f6cf92]/40 text-xs font-medium text-[#4A1A11]">
              No Image
            </div>
          )}

          <div className="min-w-0 flex-1">
            {isArchived ? (
              <h2 className="truncate text-lg font-semibold text-[#4A1A11]">
                {course.title}
              </h2>
            ) : (
              <Link
                href={`/courses/${course._id}`}
                className="block truncate text-lg font-semibold text-[#4A1A11] hover:underline"
              >
                {course.title}
              </Link>
            )}
            <div className="mt-1 flex items-center gap-2 text-sm font-semibold text-[#4A1A11]">
              {hasDiscount && (
                <span className="text-xs font-normal text-gray-500 line-through">
                  ₹{course.originalPrice}
                </span>
              )}
              <span>
                {typeof course.discountedPrice === "number"
                  ? `₹${course.discountedPrice}`
                  : "Price unavailable"}
              </span>
            </div>
          </div>
        </div>

        <p className="mb-4 line-clamp-2 text-sm text-[#4D5557]">
          {course.description || "No description provided."}
        </p>
      </div>

      <div className="mt-auto flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={() => onEdit(course)}
          disabled={busy}
          title="Edit"
          aria-label={`Edit ${course.title}`}
          className="inline-flex items-center justify-center rounded-full p-1.5 text-[#4A1A11] transition hover:bg-[#4A1A11]/10 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Pencil className="h-5 w-5" aria-hidden="true" />
        </button>

        {!isArchived && onArchive && (
          <button
            type="button"
            onClick={() => onArchive(course)}
            disabled={busy}
            title="Archive"
            aria-label={`Archive ${course.title}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-amber-700 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Archive className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        {isArchived && onRestore && (
          <button
            type="button"
            onClick={() => onRestore(course)}
            disabled={busy}
            title="Restore"
            aria-label={`Restore ${course.title}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArchiveRestore className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(course)}
            disabled={busy}
            title="Delete"
            aria-label={`Delete ${course.title}`}
            className="inline-flex items-center justify-center rounded-full p-1.5 text-red-600 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};

export default CourseCard;
