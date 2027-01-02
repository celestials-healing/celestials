'use client';

import { useEffect, useRef, useState, ChangeEvent, FormEvent } from 'react';
import Image from 'next/image';
import type { Product as AdminProductItem } from '@/app/types/product';
import {
  ADMIN_CATEGORY_OPTIONS,
  ADMIN_IMAGE_MAX_COUNT,
  createAdminProduct,
  readFilesAsDataUrls,
  updateAdminProduct,
  validateSelectedImageFiles,
} from '@/lib/admin-catalogue-client';

interface PendingImageFile {
  file: File;
  previewUrl: string;
}

interface ProductFormProps {
  mode: 'create' | 'edit';
  initialProduct?: AdminProductItem | null;
  onSuccess?: (product: AdminProductItem) => void | Promise<void>;
  onCancel?: () => void;
  onSubmittingChange?: (submitting: boolean) => void;
}

export default function ProductForm({
  mode,
  initialProduct = null,
  onSuccess,
  onCancel,
  onSubmittingChange,
}: ProductFormProps) {
  const [name, setName] = useState(initialProduct?.name ?? '');
  const [description, setDescription] = useState(initialProduct?.description ?? '');
  const [deliveryInfo, setDeliveryInfo] = useState(initialProduct?.deliveryInfo ?? '');
  const [onSale, setOnSale] = useState<'Yes' | 'No'>(
    initialProduct?.onSale === 'Yes' ? 'Yes' : 'No'
  );
  const [price, setPrice] = useState(
    initialProduct ? String(initialProduct.price ?? '') : ''
  );
  const [priceDrop, setPriceDrop] = useState(
    initialProduct ? String(initialProduct.priceDrop ?? 0) : '0'
  );
  const [fields, setFields] = useState<string[]>(initialProduct?.fields ?? []);
  const [retainedImageUrls, setRetainedImageUrls] = useState<string[]>(
    initialProduct?.imageUrls ?? []
  );
  const [newImages, setNewImages] = useState<PendingImageFile[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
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

  const setBusy = (next: boolean) => {
    setSubmitting(next);
    onSubmittingChange?.(next);
  };

  const handleCheckboxChange = (field: string) => {
    setFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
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
    setSuccessMessage(null);

    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    const trimmedDelivery = deliveryInfo.trim();
    const priceNum = Number(price);
    const priceDropNum = priceDrop.trim() === '' ? 0 : Number(priceDrop);

    if (trimmedName.length < 2) {
      setErrorMessage('Product name must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setErrorMessage('Regular price must be greater than ₹0.');
      return;
    }
    if (!Number.isFinite(priceDropNum) || priceDropNum < 0) {
      setErrorMessage('Sale price must be a non-negative number.');
      return;
    }
    if (onSale === 'Yes') {
      if (priceDropNum <= 0) {
        setErrorMessage('When On Sale is Yes, the final sale price must be greater than ₹0.');
        return;
      }
      if (priceDropNum > priceNum) {
        setErrorMessage('Sale price cannot exceed regular product price.');
        return;
      }
    } else if (priceDropNum > priceNum) {
      setErrorMessage('Sale price cannot exceed regular product price.');
      return;
    }

    if (retainedImageUrls.length + newImages.length > ADMIN_IMAGE_MAX_COUNT) {
      setErrorMessage(`Cannot attach more than ${ADMIN_IMAGE_MAX_COUNT} images per product.`);
      return;
    }

    setBusy(true);
    try {
      const uploadedDataUrls = await readFilesAsDataUrls(
        newImages.map((item) => item.file)
      );

      const payload = {
        name: trimmedName,
        description: trimmedDesc,
        deliveryInfo: trimmedDelivery,
        onSale,
        price: priceNum,
        priceDrop: onSale === 'Yes' ? priceDropNum : priceDropNum,
        fields,
        images: [...retainedImageUrls, ...uploadedDataUrls],
      };

      const result =
        mode === 'edit' && initialProduct
          ? await updateAdminProduct(initialProduct._id, payload)
          : await createAdminProduct(payload);

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      if (mode === 'create') {
        setName('');
        setDescription('');
        setDeliveryInfo('');
        setOnSale('No');
        setPrice('');
        setPriceDrop('0');
        setFields([]);
        setRetainedImageUrls([]);
        setNewImages((prev) => {
          prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
          return [];
        });
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        setSuccessMessage('Product added successfully.');
      } else {
        setSuccessMessage('Product updated successfully.');
      }

      await onSuccess?.(result.data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save product. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 text-[#4A1A11]">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
        >
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm font-medium text-green-800"
        >
          {successMessage}
        </div>
      )}

      <div>
        <label htmlFor="product-images" className="mb-1 block font-semibold">Product Images</label>
        <p className="mb-2 text-xs text-[#4D5557]">
          JPEG, PNG, or WebP only (max {ADMIN_IMAGE_MAX_COUNT} images total, 5 MB each).
        </p>
        <input
          id="product-images"
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={handleImageChange}
          disabled={
            submitting || retainedImageUrls.length + newImages.length >= ADMIN_IMAGE_MAX_COUNT
          }
          className="mb-3 block w-full text-sm text-[#4D5557] file:mr-4 file:rounded-md file:border-0 file:bg-[#4A1A11] file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-[#32120b] disabled:opacity-60"
        />

        {(retainedImageUrls.length > 0 || newImages.length > 0) && (
          <div className="flex flex-wrap gap-3">
            {retainedImageUrls.map((src, index) => (
              <div
                key={`retained-${src}-${index}`}
                className="relative overflow-hidden rounded-lg border border-gray-300 bg-gray-50"
              >
                <Image
                  src={src}
                  alt={`Existing product image ${index + 1}`}
                  width={96}
                  height={96}
                  unoptimized
                  className="h-24 w-24 object-cover"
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
                className="relative overflow-hidden rounded-lg border border-[#4A1A11]/40 bg-amber-50"
              >
                <Image
                  src={item.previewUrl}
                  alt={`New product upload ${index + 1}`}
                  width={96}
                  height={96}
                  unoptimized
                  className="h-24 w-24 object-cover"
                />
                <span className="absolute bottom-1 left-1 rounded bg-[#4A1A11]/85 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                  New
                </span>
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

      <div>
        <label htmlFor="product-name" className="mb-1 block font-semibold">Name</label>
        <input
          id="product-name"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={submitting}
          placeholder="Enter product name"
          className="w-full rounded-md border border-gray-300 bg-white px-4 py-2 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          required
        />
      </div>

      <div>
        <label htmlFor="product-description" className="mb-1 block font-semibold">Description</label>
        <textarea
          id="product-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={submitting}
          placeholder="Enter description"
          rows={3}
          className="w-full rounded-md border border-gray-300 bg-white px-4 py-2 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
        />
      </div>

      <div>
        <label className="mb-2 block font-semibold">Categories</label>
        <div className="flex flex-wrap gap-6">
          {ADMIN_CATEGORY_OPTIONS.map((field) => (
            <label key={field} className="flex items-center">
              <input
                type="checkbox"
                checked={fields.includes(field)}
                onChange={() => handleCheckboxChange(field)}
                disabled={submitting}
                className="mr-2 h-4 w-4 rounded border-gray-300 text-[#4A1A11] focus:ring-[#4A1A11]"
              />
              <span>{field}</span>
            </label>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="product-delivery-info" className="mb-1 block font-semibold">Delivery Info</label>
        <input
          id="product-delivery-info"
          type="text"
          value={deliveryInfo}
          onChange={(e) => setDeliveryInfo(e.target.value)}
          disabled={submitting}
          placeholder="Enter delivery info"
          className="w-full rounded-md border border-gray-300 bg-white px-4 py-2 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="product-on-sale" className="mb-1 block font-semibold">On Sale</label>
          <select
            id="product-on-sale"
            value={onSale}
            onChange={(e) => setOnSale(e.target.value === 'Yes' ? 'Yes' : 'No')}
            disabled={submitting}
            className="w-full rounded-md border border-gray-300 bg-white px-4 py-2 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          >
            <option value="No">No</option>
            <option value="Yes">Yes</option>
          </select>
        </div>

        <div>
          <label htmlFor="product-regular-price" className="mb-1 block font-semibold">Regular Price (₹)</label>
          <input
            id="product-regular-price"
            type="number"
            min="1"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            disabled={submitting}
            placeholder="Enter regular price"
            className="w-full rounded-md border border-gray-300 bg-white px-4 py-2 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          />
        </div>

        <div>
          <label htmlFor="product-sale-price" className="mb-1 block font-semibold">Final Sale Price (₹)</label>
          <input
            id="product-sale-price"
            type="number"
            min="0"
            step="0.01"
            value={priceDrop}
            onChange={(e) => setPriceDrop(e.target.value)}
            disabled={submitting}
            placeholder="Final sale price (₹)"
            className="w-full rounded-md border border-gray-300 bg-white px-4 py-2 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          />
          <p className="mt-1 text-xs text-[#4D5557]">
            {onSale === 'Yes'
              ? 'Customer pays this discounted selling price (must be > ₹0 and ≤ Regular Price).'
              : 'Ignored while On Sale is "No"; customer pays Regular Price.'}
          </p>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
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
              : 'Adding Product...'
            : mode === 'edit'
              ? 'Save Changes'
              : 'Add Product'}
        </button>
      </div>
    </form>
  );
}
