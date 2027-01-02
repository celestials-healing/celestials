'use client';

import { useEffect, useRef, useState, ChangeEvent, FormEvent } from 'react';
import Image from 'next/image';
import type { Product as AdminCourseItem } from '@/app/types/product2';
import {
  ADMIN_CATEGORY_OPTIONS,
  ADMIN_IMAGE_MAX_COUNT,
  createAdminCourse,
  readFilesAsDataUrls,
  updateAdminCourse,
  validateSelectedImageFiles,
} from '@/lib/admin-catalogue-client';
import { COURSE_CATEGORIES } from '@/app/admin/Courses/categories';

interface PendingImageFile {
  file: File;
  previewUrl: string;
}

interface CourseFormProps {
  mode: 'create' | 'edit';
  initialCourse?: AdminCourseItem | null;
  initialFields?: string[];
  onSuccess?: (course: AdminCourseItem) => void | Promise<void>;
  onCancel?: () => void;
  onSubmittingChange?: (submitting: boolean) => void;
}

export default function CourseForm({
  mode,
  initialCourse = null,
  initialFields = [],
  onSuccess,
  onCancel,
  onSubmittingChange,
}: CourseFormProps) {
  const [title, setTitle] = useState(initialCourse?.title ?? '');
  const [description, setDescription] = useState(initialCourse?.description ?? '');
  const [bulletPoints, setBulletPoints] = useState<string[]>(
    initialCourse?.bulletPoints && initialCourse.bulletPoints.length > 0
      ? initialCourse.bulletPoints
      : ['']
  );
  const [originalPrice, setOriginalPrice] = useState(
    initialCourse?.originalPrice !== undefined ? String(initialCourse.originalPrice) : ''
  );
  const [discountedPrice, setDiscountedPrice] = useState(
    initialCourse?.discountedPrice !== undefined ? String(initialCourse.discountedPrice) : ''
  );
  const [fields, setFields] = useState<string[]>(
    initialCourse?.fields ?? initialFields
  );
  const [retainedImageUrls, setRetainedImageUrls] = useState<string[]>(
    initialCourse?.imageUrls ?? []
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

  const handleFieldChange = (field: string) => {
    setFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  };

  const handleBulletChange = (index: number, value: string) => {
    setBulletPoints((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  };

  const addBulletPoint = () => {
    setBulletPoints((prev) => [...prev, '']);
  };

  const removeBulletPoint = (index: number) => {
    setBulletPoints((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      return next.length > 0 ? next : [''];
    });
  };

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const selectedFiles = Array.from(fileList);
    const totalRetainedAndExistingPending = retainedImageUrls.length + newImages.length;
    const validationError = validateSelectedImageFiles(
      selectedFiles,
      totalRetainedAndExistingPending
    );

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

    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const origNum = Number(originalPrice);
    const discNum = Number(discountedPrice);

    if (trimmedTitle.length < 2) {
      setErrorMessage('Course title must be at least 2 characters.');
      return;
    }
    if (trimmedDescription.length < 2) {
      setErrorMessage('Course description must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(origNum) || origNum <= 0) {
      setErrorMessage('Original price must be greater than ₹0.');
      return;
    }
    if (!Number.isFinite(discNum) || discNum <= 0) {
      setErrorMessage('Discounted price must be greater than ₹0.');
      return;
    }
    if (discNum > origNum) {
      setErrorMessage('Discounted price cannot exceed original price.');
      return;
    }
    if (retainedImageUrls.length + newImages.length > ADMIN_IMAGE_MAX_COUNT) {
      setErrorMessage(`Cannot attach more than ${ADMIN_IMAGE_MAX_COUNT} images per course.`);
      return;
    }

    setBusy(true);
    try {
      const uploadedDataUrls = await readFilesAsDataUrls(
        newImages.map((item) => item.file)
      );

      const payload = {
        title: trimmedTitle,
        description: trimmedDescription,
        bulletPoints: bulletPoints.map((p) => p.trim()).filter(Boolean),
        originalPrice: origNum,
        discountedPrice: discNum,
        fields,
        images: [...retainedImageUrls, ...uploadedDataUrls],
      };

      const result =
        mode === 'edit' && initialCourse
          ? await updateAdminCourse(initialCourse._id, payload)
          : await createAdminCourse(payload);

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      if (mode === 'create') {
        setTitle('');
        setDescription('');
        setBulletPoints(['']);
        setOriginalPrice('');
        setDiscountedPrice('');
        setFields(initialFields);
        setRetainedImageUrls([]);
        setNewImages((prev) => {
          prev.forEach((item) => URL.revokeObjectURL(item.previewUrl));
          return [];
        });
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        setSuccessMessage('Course added successfully.');
      } else {
        setSuccessMessage('Course updated successfully.');
      }

      await onSuccess?.(result.data);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save course. Please try again.'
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
        <label htmlFor="course-title" className="mb-1 block font-semibold">Course Title</label>
        <input
          id="course-title"
          type="text"
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={submitting}
          placeholder="Enter course title"
          className="w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          required
        />
      </div>

      <div>
        <label className="mb-2 block font-semibold">Course Categories</label>
        <div className="flex flex-wrap gap-4">
          {ADMIN_CATEGORY_OPTIONS.map((field) => (
            <label key={field} className="flex items-center space-x-2">
              <input
                type="checkbox"
                checked={fields.includes(field)}
                onChange={() => handleFieldChange(field)}
                disabled={submitting}
                className="h-4 w-4 rounded border-gray-300 text-[#4A1A11] focus:ring-[#4A1A11]"
              />
              <span className="text-sm font-medium">{field}</span>
            </label>
          ))}
        </div>
        {(() => {
          const activeCategories = COURSE_CATEGORIES.filter((cat) =>
            fields.some((f) => f.trim().toLowerCase() === cat.label.toLowerCase())
          );
          if (activeCategories.length === 0) return null;

          return (
            <div className="mt-4 rounded-lg border border-[#4A1A11]/15 bg-[#f6cf92]/15 p-3">
              <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#4A1A11]">
                Subcategories
              </span>
              <div className="space-y-3">
                {activeCategories.map((cat) => (
                  <div key={cat.slug}>
                    <p className="mb-1.5 text-xs font-semibold text-[#4D5557]">{cat.label}</p>
                    <div className="flex flex-wrap gap-3">
                      {cat.subcategories.map((sub) => (
                        <label key={`${cat.slug}-${sub.key}`} className="flex items-center space-x-2">
                          <input
                            type="checkbox"
                            checked={fields.some(
                              (f) => f.trim().toLowerCase() === sub.title.toLowerCase()
                            )}
                            onChange={() => handleFieldChange(sub.title)}
                            disabled={submitting}
                            className="h-4 w-4 rounded border-gray-300 text-[#4A1A11] focus:ring-[#4A1A11]"
                          />
                          <span className="text-xs font-medium text-[#4A1A11]">{sub.title}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
        {fields.length > 0 && (
          <p className="mt-2 text-sm text-[#4D5557]">Selected: {fields.join(', ')}</p>
        )}
      </div>

      <div>
        <label htmlFor="course-images" className="mb-1 block font-semibold">Course Images</label>
        <p className="mb-2 text-xs text-[#4D5557]">
          JPEG, PNG, or WebP only (max {ADMIN_IMAGE_MAX_COUNT} images total, 5 MB each).
        </p>
        <input
          id="course-images"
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
                  alt={`Existing course image ${index + 1}`}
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
                  alt={`New upload ${index + 1}`}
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
        <label htmlFor="course-description" className="mb-1 block font-semibold">Description</label>
        <textarea
          id="course-description"
          name="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={submitting}
          className="h-36 w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          required
        />
      </div>

      <div>
        <span className="mb-2 block font-semibold">Key Learnings</span>
        {bulletPoints.map((point, index) => (
          <div key={index} className="mb-2 flex items-center space-x-2">
            <input
              type="text"
              value={point}
              onChange={(e) => handleBulletChange(index, e.target.value)}
              disabled={submitting}
              aria-label={`Learning point ${index + 1}`}
              placeholder={`Learning point ${index + 1}`}
              className="w-full rounded-md border border-gray-300 bg-white p-2 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            />
            <button
              type="button"
              onClick={() => removeBulletPoint(index)}
              disabled={submitting}
              aria-label={`Remove bullet point ${index + 1}`}
              className="rounded px-2 py-1 font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={addBulletPoint}
          disabled={submitting}
          className="mt-1 rounded bg-[#4A1A11] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#32120b] disabled:opacity-60"
        >
          + Add Point
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="course-original-price" className="mb-1 block font-semibold">Original Price (₹)</label>
          <input
            id="course-original-price"
            type="number"
            min="1"
            step="0.01"
            value={originalPrice}
            onChange={(e) => setOriginalPrice(e.target.value)}
            disabled={submitting}
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          />
        </div>
        <div>
          <label htmlFor="course-discounted-price" className="mb-1 block font-semibold">Discounted Selling Price (₹)</label>
          <input
            id="course-discounted-price"
            type="number"
            min="1"
            step="0.01"
            value={discountedPrice}
            onChange={(e) => setDiscountedPrice(e.target.value)}
            disabled={submitting}
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          />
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
              : 'Adding Course...'
            : mode === 'edit'
              ? 'Save Changes'
              : 'Add Course'}
        </button>
      </div>
    </form>
  );
}
