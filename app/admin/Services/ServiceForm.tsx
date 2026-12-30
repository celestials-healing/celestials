'use client';

import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  DEFAULT_SERVICE_CATEGORIES,
  MAX_SERVICE_DURATION_LENGTH,
  MAX_SERVICE_FEATURES_COUNT,
  MAX_SERVICE_FEATURE_LENGTH,
  MAX_SERVICE_LEVEL_LENGTH,
  MAX_SERVICE_SORT_ORDER,
  MIN_SERVICE_SORT_ORDER,
  findCanonicalServiceCategory,
  findCanonicalServiceSubcategory,
  type ServiceCategoryOption,
  type ServiceItem,
  type ServicePricingMode,
} from '@/lib/services-shared';
import { createAdminService, updateAdminService } from '@/lib/admin-services-client';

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

const PRICING_MODE_OPTIONS: ReadonlyArray<{
  value: ServicePricingMode;
  label: string;
  hint: string;
}> = [
  { value: 'fixed', label: 'Fixed Price', hint: 'Online checkout (Buy Now)' },
  { value: 'contact', label: 'Contact Us', hint: 'Enquiry redirect' },
  { value: 'coming_soon', label: 'Coming Soon', hint: 'Not yet bookable' },
];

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
  const initialCanonicalCat = findCanonicalServiceCategory(
    initialService?.category ?? defaultCategory
  );
  const resolvedInitialCategory =
    mode === 'edit'
      ? initialCanonicalCat?.name ?? initialService?.category ?? ''
      : initialCanonicalCat?.name ?? '';

  const initialCanonicalSub = initialCanonicalCat
    ? findCanonicalServiceSubcategory(
        initialCanonicalCat,
        initialService?.subcategory ?? defaultSubcategory
      )
    : null;
  const resolvedInitialSubcategory =
    mode === 'edit'
      ? initialCanonicalSub ?? initialService?.subcategory ?? ''
      : initialCanonicalSub ?? '';

  const initialPricingMode: ServicePricingMode = initialService?.pricingMode ?? 'fixed';

  const [title, setTitle] = useState(initialService?.title ?? '');
  const [category, setCategory] = useState(resolvedInitialCategory);
  const [subcategory, setSubcategory] = useState(resolvedInitialSubcategory);
  const [description, setDescription] = useState(initialService?.description ?? '');
  const [pricingMode, setPricingMode] = useState<ServicePricingMode>(initialPricingMode);
  const [price, setPrice] = useState(
    initialPricingMode === 'fixed' &&
      initialService?.price !== undefined &&
      initialService.price > 0
      ? String(initialService.price)
      : ''
  );
  const [duration, setDuration] = useState(initialService?.duration ?? '');
  const [level, setLevel] = useState(initialService?.level ?? '');
  const [features, setFeatures] = useState<string[]>(
    Array.isArray(initialService?.features) ? initialService.features : []
  );
  const [draftFeature, setDraftFeature] = useState('');
  const [sortOrder, setSortOrder] = useState(
    initialService?.sortOrder !== undefined ? String(initialService.sortOrder) : '0'
  );
  const [isActive, setIsActive] = useState(initialService?.isActive ?? true);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canonicalCategories =
    DEFAULT_SERVICE_CATEGORIES.length > 0 ? DEFAULT_SERVICE_CATEGORIES : categories;
  const activeCategoryOption = findCanonicalServiceCategory(category);
  const validSubcategories = activeCategoryOption?.subcategories ?? [];

  const isLegacyCategory = Boolean(
    mode === 'edit' &&
      initialService?.category &&
      category === initialService.category &&
      !findCanonicalServiceCategory(category)
  );
  const isLegacySubcategory = Boolean(
    mode === 'edit' &&
      initialService?.subcategory &&
      subcategory === initialService.subcategory &&
      (!activeCategoryOption || !findCanonicalServiceSubcategory(activeCategoryOption, subcategory))
  );

  const setBusy = (next: boolean) => {
    setSubmitting(next);
    onSubmittingChange?.(next);
  };

  const handleCategoryChange = (nextCategory: string) => {
    setCategory(nextCategory);
    const nextCatOpt = findCanonicalServiceCategory(nextCategory);
    if (!nextCatOpt) {
      setSubcategory('');
      return;
    }
    const matchingSub = findCanonicalServiceSubcategory(nextCatOpt, subcategory);
    if (matchingSub) {
      setSubcategory(matchingSub);
    } else if (
      mode === 'edit' &&
      initialService?.category &&
      nextCategory.trim().toLowerCase() === initialService.category.trim().toLowerCase()
    ) {
      setSubcategory(initialService.subcategory);
    } else {
      setSubcategory('');
    }
  };

  const handleAddHighlight = () => {
    const trimmed = draftFeature.trim();
    if (!trimmed) {
      setErrorMessage('Enter a highlight before adding.');
      return;
    }
    if (trimmed.length > MAX_SERVICE_FEATURE_LENGTH) {
      setErrorMessage(`Each highlight cannot exceed ${MAX_SERVICE_FEATURE_LENGTH} characters.`);
      return;
    }
    if (features.length >= MAX_SERVICE_FEATURES_COUNT) {
      setErrorMessage(`Cannot add more than ${MAX_SERVICE_FEATURES_COUNT} highlights.`);
      return;
    }
    setErrorMessage(null);
    setFeatures((prev) => [...prev, trimmed]);
    setDraftFeature('');
  };

  const handleDraftKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddHighlight();
    }
  };

  const handleEditHighlight = (index: number, nextValue: string) => {
    setFeatures((prev) => prev.map((item, idx) => (idx === index ? nextValue : item)));
  };

  const handleRemoveHighlight = (index: number) => {
    setFeatures((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleMoveHighlight = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= features.length) return;
    setFeatures((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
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
    const trimmedDuration = duration.trim();
    const trimmedLevel = level.trim();

    if (trimmedTitle.length < 2) {
      setErrorMessage('Service name must be at least 2 characters.');
      return;
    }
    if (!trimmedCategory) {
      setErrorMessage('Please select a category.');
      return;
    }
    if (!trimmedSubcategory) {
      setErrorMessage('Please select a subcategory.');
      return;
    }
    if (trimmedDescription.length < 2) {
      setErrorMessage('Description must be at least 2 characters.');
      return;
    }
    if (trimmedDuration.length > MAX_SERVICE_DURATION_LENGTH) {
      setErrorMessage(`Duration cannot exceed ${MAX_SERVICE_DURATION_LENGTH} characters.`);
      return;
    }
    if (trimmedLevel.length > MAX_SERVICE_LEVEL_LENGTH) {
      setErrorMessage(`Badge / level cannot exceed ${MAX_SERVICE_LEVEL_LENGTH} characters.`);
      return;
    }

    let finalPrice = 0;
    if (pricingMode === 'fixed') {
      const parsedPrice = Number(price);
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        setErrorMessage('Fixed Price services require a price greater than ₹0.');
        return;
      }
      finalPrice = parsedPrice;
    }

    const pendingDraft = draftFeature.trim();
    const candidateFeatures = pendingDraft ? [...features, pendingDraft] : [...features];

    if (candidateFeatures.length > MAX_SERVICE_FEATURES_COUNT) {
      setErrorMessage(`Cannot add more than ${MAX_SERVICE_FEATURES_COUNT} highlights.`);
      return;
    }

    const cleanedFeatures: string[] = [];
    for (let i = 0; i < candidateFeatures.length; i += 1) {
      const item = candidateFeatures[i].trim();
      if (!item) {
        setErrorMessage(`Highlight #${i + 1} cannot be empty. Remove blank highlights before saving.`);
        return;
      }
      if (item.length > MAX_SERVICE_FEATURE_LENGTH) {
        setErrorMessage(
          `Highlight #${i + 1} cannot exceed ${MAX_SERVICE_FEATURE_LENGTH} characters.`
        );
        return;
      }
      cleanedFeatures.push(item);
    }

    const parsedSortOrder = sortOrder.trim() === '' ? 0 : Number(sortOrder);
    if (
      !Number.isFinite(parsedSortOrder) ||
      !Number.isInteger(parsedSortOrder) ||
      parsedSortOrder < MIN_SERVICE_SORT_ORDER ||
      parsedSortOrder > MAX_SERVICE_SORT_ORDER
    ) {
      setErrorMessage(
        `Display order must be a whole number between ${MIN_SERVICE_SORT_ORDER} and ${MAX_SERVICE_SORT_ORDER}.`
      );
      return;
    }

    setBusy(true);
    try {
      const payload = {
        title: trimmedTitle,
        category: trimmedCategory,
        subcategory: trimmedSubcategory,
        description: trimmedDescription,
        pricingMode,
        price: finalPrice,
        duration: trimmedDuration,
        level: trimmedLevel,
        features: cleanedFeatures,
        sortOrder: parsedSortOrder,
        isActive,
      };

      const result =
        mode === 'edit' && initialService
          ? await updateAdminService(initialService._id, payload)
          : await createAdminService(payload);

      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }

      if (pendingDraft) {
        setFeatures(cleanedFeatures);
        setDraftFeature('');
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
        <label htmlFor="service-title" className="mb-1 block text-sm font-semibold">
          Service Name
        </label>
        <input
          id="service-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={submitting}
          placeholder="e.g., Vedic Astrology Consultations"
          className="w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          required
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="service-category" className="mb-1 block text-sm font-semibold">
            Category
          </label>
          <select
            id="service-category"
            value={category}
            onChange={(e) => handleCategoryChange(e.target.value)}
            disabled={submitting}
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          >
            <option value="" disabled>
              Select category
            </option>
            {isLegacyCategory && initialService && (
              <option value={initialService.category}>
                {initialService.category} (Legacy)
              </option>
            )}
            {canonicalCategories.map((entry) => (
              <option key={entry.name} value={entry.name}>
                {entry.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="service-subcategory" className="mb-1 block text-sm font-semibold">
            Subcategory
          </label>
          <select
            id="service-subcategory"
            value={subcategory}
            onChange={(e) => setSubcategory(e.target.value)}
            disabled={submitting || !category}
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            required
          >
            <option value="" disabled>
              {category ? 'Select subcategory' : 'Select a category first'}
            </option>
            {isLegacySubcategory && initialService && (
              <option value={initialService.subcategory}>
                {initialService.subcategory} (Legacy)
              </option>
            )}
            {validSubcategories.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Pricing Mode & Price */}
      <div className="rounded-lg border border-[#4a1a11]/15 bg-[#fdf5e9]/65 p-4 space-y-3">
        <div>
          <span className="mb-2 block text-sm font-semibold">Pricing &amp; Availability Mode</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {PRICING_MODE_OPTIONS.map((opt) => {
              const selected = pricingMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={submitting}
                  onClick={() => setPricingMode(opt.value)}
                  className={`rounded-lg border px-3 py-2 text-left transition ${
                    selected
                      ? 'border-[#541b0c] bg-[#541b0c] text-white shadow-xs'
                      : 'border-[#4a1a11]/20 bg-white text-[#4A1A11] hover:bg-[#fdf3e3]'
                  } disabled:opacity-60`}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div
                    className={`mt-0.5 text-[11px] ${
                      selected ? 'text-white/85' : 'text-[#494949]'
                    }`}
                  >
                    {opt.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="service-price" className="mb-1 block text-sm font-semibold">
              Price (₹)
            </label>
            <input
              id="service-price"
              type="number"
              min="1"
              step="0.01"
              value={pricingMode === 'fixed' ? price : ''}
              onChange={(e) => setPrice(e.target.value)}
              onWheel={(e) => e.currentTarget.blur()}
              disabled={submitting || pricingMode !== 'fixed'}
              placeholder={
                pricingMode === 'fixed'
                  ? 'e.g., 21000'
                  : pricingMode === 'contact'
                    ? 'Disabled (Contact Us)'
                    : 'Disabled (Coming Soon)'
              }
              className="w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500"
              required={pricingMode === 'fixed'}
            />
            {pricingMode !== 'fixed' && (
              <p className="mt-1 text-xs text-[#494949]">
                Online checkout price is disabled in{' '}
                {pricingMode === 'contact' ? 'Contact Us' : 'Coming Soon'} mode.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="service-sort-order" className="mb-1 block text-sm font-semibold">
              Display Order
            </label>
            <input
              id="service-sort-order"
              type="number"
              min={MIN_SERVICE_SORT_ORDER}
              max={MAX_SERVICE_SORT_ORDER}
              step="1"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              onWheel={(e) => e.currentTarget.blur()}
              disabled={submitting}
              placeholder="0"
              className="w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
            />
            <p className="mt-1 text-xs text-[#494949]">
              Lower numbers appear earlier on user service pages.
            </p>
          </div>
        </div>
      </div>

      {/* Card Metadata: Duration & Badge / Level */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="service-duration" className="mb-1 block text-sm font-semibold">
            Duration
          </label>
          <input
            id="service-duration"
            type="text"
            maxLength={MAX_SERVICE_DURATION_LENGTH}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            disabled={submitting}
            placeholder="e.g., 1 Hr Consultation, Per Session, Custom"
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          />
        </div>

        <div>
          <label htmlFor="service-level" className="mb-1 block text-sm font-semibold">
            Badge / Level
          </label>
          <input
            id="service-level"
            type="text"
            maxLength={MAX_SERVICE_LEVEL_LENGTH}
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            disabled={submitting}
            placeholder="e.g., Foundation, Comprehensive, Beginner"
            className="w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          />
        </div>
      </div>

      <div>
        <label htmlFor="service-description" className="mb-1 block text-sm font-semibold">
          Description
        </label>
        <textarea
          id="service-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={submitting}
          placeholder="Describe what this service includes..."
          className="h-28 w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          required
        />
      </div>

      {/* Dynamic Highlights */}
      <div className="rounded-lg border border-[#4a1a11]/15 bg-[#fdf5e9]/65 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <label htmlFor="service-new-highlight" className="block text-sm font-semibold">
              Service Highlights
            </label>
            <p className="text-xs text-[#494949]">
              Add bullet points displayed on the service card ({features.length}/
              {MAX_SERVICE_FEATURES_COUNT}).
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            id="service-new-highlight"
            type="text"
            value={draftFeature}
            onChange={(e) => setDraftFeature(e.target.value)}
            onKeyDown={handleDraftKeyDown}
            disabled={submitting || features.length >= MAX_SERVICE_FEATURES_COUNT}
            maxLength={MAX_SERVICE_FEATURE_LENGTH}
            placeholder="e.g., 10 Questions covered"
            className="flex-1 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
          />
          <button
            type="button"
            onClick={handleAddHighlight}
            disabled={submitting || features.length >= MAX_SERVICE_FEATURES_COUNT}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#541b0c] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#38150e] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add
          </button>
        </div>

        {features.length > 0 && (
          <ul className="space-y-2" aria-label="Service highlights list">
            {features.map((item, index) => (
              <li
                key={`highlight-${index}`}
                className="flex items-center gap-2 rounded-md border border-[#4a1a11]/15 bg-white p-2"
              >
                <span className="w-5 shrink-0 text-center text-xs font-semibold text-[#494949]">
                  {index + 1}.
                </span>
                <input
                  type="text"
                  value={item}
                  onChange={(e) => handleEditHighlight(index, e.target.value)}
                  disabled={submitting}
                  maxLength={MAX_SERVICE_FEATURE_LENGTH}
                  aria-label={`Highlight ${index + 1}`}
                  className="flex-1 rounded border border-gray-200 px-2.5 py-1.5 text-sm text-[#2c2c2c] focus:border-[#4A1A11] focus:outline-none disabled:bg-gray-100"
                />
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMoveHighlight(index, -1)}
                    disabled={submitting || index === 0}
                    title="Move highlight up"
                    aria-label={`Move highlight ${index + 1} up`}
                    className="rounded p-1.5 text-[#4A1A11] hover:bg-[#f6cf92]/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveHighlight(index, 1)}
                    disabled={submitting || index === features.length - 1}
                    title="Move highlight down"
                    aria-label={`Move highlight ${index + 1} down`}
                    className="rounded p-1.5 text-[#4A1A11] hover:bg-[#f6cf92]/40 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveHighlight(index)}
                    disabled={submitting}
                    title="Remove highlight"
                    aria-label={`Remove highlight ${index + 1}`}
                    className="rounded p-1.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex items-center justify-between pt-1">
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

      <div className="flex flex-col-reverse gap-3 border-t border-[#4a1a11]/10 pt-4 sm:flex-row sm:justify-end">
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
