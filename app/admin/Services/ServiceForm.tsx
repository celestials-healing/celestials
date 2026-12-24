'use client';

import { useEffect, useRef, useState, ChangeEvent, FormEvent } from 'react';
import {
  ADMIN_IMAGE_MAX_COUNT,
  readFilesAsDataUrls,
  validateSelectedImageFiles,
} from '@/lib/admin-catalogue-client';
import type { ServiceCategoryOption, ServiceItem } from '@/lib/services-shared';
import { createAdminService, updateAdminService } from '@/lib/admin-services-client';

interface PendingImageFile {
  file: File;
  previewUrl: string;
}

interface ServiceFormProps {
  mode: 'create' | 'edit';
  categories: ServiceCategoryOption[];
  initialService?: ServiceItem | null;
  defaultCategory?: string;
  defaultSubcategory?: string;
  onSuccess?: (service: ServiceItem) => void | Promise<void>;
  onCancel?: () => void;
  onSubmittingChange?: (submitting: boolean) => void;
}

export default function ServiceForm({
  mode,
  categories,
  initialService = null,
  defaultCategory = '',
  defaultSubcategory = '',
  onSuccess,
  onCancel,
  onSubmittingChange,
}: ServiceFormProps) {
  const initialCat = initialService?.category ?? defaultCategory;
  const initialSub = initialService?.subcategory ?? defaultSubcategory;

  const [title, setTitle] = useState(initialService?.title ?? '');
  const [category, setCategory] = useState(initialCat);
  const [subcategory, setSubcategory] = useState(initialSub);
  const [description, setDescription] = useState(initialService?.description ?? '');
  const [price, setPrice] = useState(
    initialService?.price !== undefined ? String(initialService.price) : ''
  );
  const [isActive, setIsActive] = useState(initialService?.isActive ?? true);
  const [retainedImageUrls, setRetainedImageUrls] = useState<string[]>(
    initialService?.imageUrls ?? []
  );
  const [newImages, setNewImages] = useState<PendingImageFile[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const latestPendingRef = useRef<PendingImageFile[]>([]);

  useEffect(() => {
    latestPendingRef.current = newImages;
  }, [newImages]);

  useEffect(() => {
    return () => {
      latestPendingRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  const matchedCategoryOption = categories.find(
    (entry) => entry.name.toLowerCase() === category.trim().toLowerCase()
  );
  const suggestedSubcategories = matchedCategoryOption?.subcategories ?? [];

  const setBusy = (next: boolean) => {
    setSubmitting(next);
    onSubmittingChange?.(next);
  };

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const selectedFiles = Array.from(fileList);
    const totalCount = retainedImageUrls.length + newImages.length;
    const validationError = validateSelectedImageFiles(selectedFiles, totalCount);

    if (validationError) {
      setErrorMessage(validationError);
      e.target.value = '';
      return;
    }

    setErrorMessage(null);
    const entries = selectedFiles.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setNewImages((prev) => [...prev, ...entries]);
    e.target.value = '';
  };

  const removeRetainedImage = (index: number) => {
    setRetainedImageUrls((prev) => prev.filter((_, idx) => idx !== index));
  };

  const removeNewImage = (index: number) => {
    setNewImages((prev) => {
      const target = prev[index];
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMessage(null);

    const trimmedTitle = title.trim();
    const trimmedCategory = category.trim();
    const trimmedSubcategory = subcategory.trim();
    const trimmedDescription = description.trim();
    const parsedPrice = Number(price);

    if (trimmedTitle.length < 2) {
      setErrorMessage('Service title must be at least 2 characters.');
      return;
    }
    if (trimmedCategory.length < 2) {
      setErrorMessage('Category must be at least 2 characters.');
      return;
    }
    if (trimmedSubcategory.length < 2) {
      setErrorMessage('Subcategory must be at least 2 characters.');
      return;
    }
    if (trimmedDescription.length < 2) {
      setErrorMessage('Description must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setErrorMessage('Service price must be greater than ₹0.');
      return;
    }
    if (retainedImageUrls.length + newImages.length > ADMIN_IMAGE_MAX_COUNT) {
      setErrorMessage(`Cannot attach more than ${ADMIN_IMAGE_MAX_COUNT} images per service.`);
      return;
    }

    setBusy(true);
    try {
      const uploadedDataUrls = await readFilesAsDataUrls(
        newImages.map((item) => item.file)
      );

      const payload = {
        title: trimmedTitle,
        category: trimmedCategory,
        subcategory: trimmedSubcategory,
        description: trimmedDescription,
        price: parsedPrice,
        isActive,
        images: [...retainedImageUrls, ...uploadedDataUrls],
      };

      const result =
        mode === 'edit' && initialService
          ? await updateAdminService(initialService._id, payload)
          : await createAdminService(payload);

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      await onSuccess?.(result.data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save service. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 text-[#4A1A11]">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
        >
          {errorMessage}
        </div>
      )}

      <div>
        <label htmlFor="service-title" className="mb-1 block font-semibold">
          Service Title
        </label>
        <input
          id="service-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={submitting}
          placeholder="e.g., Vedic Birth Chart Consultation"
          className="w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          required
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="service-category" className="mb-1 block font-semibold">
            Category
          </label>
          <input
            id="service-category"
            type="text"
            list="service-category-suggestions"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            disabled={submitting}
            placeholder="Select or enter a category"
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          />
          <datalist id="service-category-suggestions">
            {categories.map((entry) => (
              <option key={entry.name} value={entry.name} />
            ))}
          </datalist>
        </div>

        <div>
          <label htmlFor="service-subcategory" className="mb-1 block font-semibold">
            Subcategory
          </label>
          <input
            id="service-subcategory"
            type="text"
            list="service-subcategory-suggestions"
            value={subcategory}
            onChange={(e) => setSubcategory(e.target.value)}
            disabled={submitting}
            placeholder="Select or enter a subcategory"
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          />
          <datalist id="service-subcategory-suggestions">
            {suggestedSubcategories.map((sub) => (
              <option key={sub} value={sub} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="service-price" className="mb-1 block font-semibold">
            Price (₹)
          </label>
          <input
            id="service-price"
            type="number"
            min="1"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            disabled={submitting}
            placeholder="0.00"
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          />
        </div>

        <div className="flex items-end pb-2">
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              disabled={submitting}
              className="h-4 w-4 rounded border-gray-300 text-[#4A1A11] focus:ring-[#4A1A11]"
            />
            <span className="text-sm font-semibold">Active Service</span>
          </label>
        </div>
      </div>

      <div>
        <label htmlFor="service-description" className="mb-1 block font-semibold">
          Description
        </label>
        <textarea
          id="service-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={submitting}
          placeholder="Describe what this service includes..."
          className="h-32 w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          required
        />
      </div>

      <div>
        <label htmlFor="service-images" className="mb-1 block font-semibold">
          Service Images (Optional)
        </label>
        <p className="mb-2 text-xs text-[#4D5557]">
          JPEG, PNG, or WebP only (max {ADMIN_IMAGE_MAX_COUNT} images total, 5 MB each).
        </p>
        <input
          id="service-images"
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={handleImageChange}
          disabled={
            submitting || retainedImageUrls.length + newImages.length >= ADMIN_IMAGE_MAX_COUNT
          }
          className="block w-full text-sm text-[#4D5557] file:mr-4 file:rounded-lg file:border-0 file:bg-[#4A1A11] file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-[#32120b] disabled:opacity-50"
        />

        {(retainedImageUrls.length > 0 || newImages.length > 0) && (
          <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4">
            {retainedImageUrls.map((url, index) => (
              <div
                key={`retained-${url}-${index}`}
                className="relative h-24 overflow-hidden rounded-lg border border-gray-300 bg-gray-50"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Existing service asset ${index + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeRetainedImage(index)}
                  disabled={submitting}
                  aria-label={`Remove existing image ${index + 1}`}
                  className="absolute right-1 top-1 rounded-full bg-black/75 px-1.5 py-0.5 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-50"
                >
                  ✕
                </button>
              </div>
            ))}
            {newImages.map((item, index) => (
              <div
                key={`new-${item.previewUrl}`}
                className="relative h-24 overflow-hidden rounded-lg border border-[#4A1A11]/40 bg-gray-50"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.previewUrl}
                  alt={`New upload ${index + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeNewImage(index)}
                  disabled={submitting}
                  aria-label={`Remove new image ${index + 1}`}
                  className="absolute right-1 top-1 rounded-full bg-black/75 px-1.5 py-0.5 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-50"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-semibold text-[#4D5557] hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-[#4A1A11] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#32120b] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting
            ? mode === 'edit'
              ? 'Saving Changes...'
              : 'Adding Service...'
            : mode === 'edit'
              ? 'Save Changes'
              : 'Add Service'}
        </button>
      </div>
    </form>
  );
}
