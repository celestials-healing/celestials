import { getServiceById, type ServiceDomain } from './service-catalog';
import {
  resolveNormalizedPricingMode,
  type CanonicalServiceCategoryName,
} from './services-shared';

export type PricingErrorCode =
  | 'INVALID_AMOUNT'
  | 'INVALID_PRODUCT_PRICING'
  | 'INVALID_COURSE_PRICING'
  | 'SERVICE_NOT_PURCHASABLE';

export class PricingValidationError extends Error {
  readonly code: PricingErrorCode;
  readonly status: 400;

  constructor(code: PricingErrorCode, message: string) {
    super(message);
    this.name = 'PricingValidationError';
    this.code = code;
    this.status = 400;
  }
}

export interface ProductPricingInput {
  onSale?: unknown;
  price?: unknown;
  priceDrop?: unknown;
}

export interface ResolvedProductPrice {
  amountRupees: number;
  amountPaise: number;
  priceSource: 'price' | 'priceDrop';
  onSale: 'Yes' | 'No';
}

export interface ProductDisplayPrice {
  sellingPrice: number | null;
  originalPrice: number | null;
  isOnSale: boolean;
}

export interface CoursePricingInput {
  originalPrice?: unknown;
  discountedPrice?: unknown;
}

export interface ResolvedCoursePrice {
  amountRupees: number;
  amountPaise: number;
  originalPriceRupees: number;
  originalPricePaise: number;
}

export interface ResolvedServicePrice {
  serviceId: string;
  name: string;
  domain: ServiceDomain;
  categoryKey: string;
  amountRupees: number;
  amountPaise: number;
}

export interface DbServicePricingInput {
  _id?: unknown;
  catalogId?: string | null;
  title?: string | null;
  category?: string | null;
  pricingMode?: unknown;
  price?: unknown;
  isActive?: boolean | null;
}

export type ServicePaymentCategoryKey = 'reiki-service' | 'astrology-service' | 'yoga-service';

const CATEGORY_TO_PAYMENT_KEY: Record<CanonicalServiceCategoryName, ServicePaymentCategoryKey> = {
  Reiki: 'reiki-service',
  Astrology: 'astrology-service',
  Yoga: 'yoga-service',
};

export interface ResolveDbServicePriceOptions {
  expectedCategory: CanonicalServiceCategoryName;
  requireActive?: boolean;
}

export interface ResolvedDbServicePrice {
  serviceId: string;
  name: string;
  category: CanonicalServiceCategoryName;
  categoryKey: ServicePaymentCategoryKey;
  amountRupees: number;
  amountPaise: number;
}

/**
 * Converts an INR rupee value to exact integer paise without floating-point drift.
 * Rejects non-numbers, non-finite values, zero/negative values, and sub-paise precision.
 */
export function rupeesToPaise(
  rupees: unknown,
  fieldLabel = 'Amount',
  errorCode: PricingErrorCode = 'INVALID_AMOUNT'
): number {
  if (typeof rupees !== 'number' || !Number.isFinite(rupees)) {
    throw new PricingValidationError(
      errorCode,
      `${fieldLabel} must be a finite number`
    );
  }

  if (rupees <= 0) {
    throw new PricingValidationError(
      errorCode,
      `${fieldLabel} must be greater than zero`
    );
  }

  const scaled = rupees * 100;
  if (!Number.isFinite(scaled)) {
    throw new PricingValidationError(
      errorCode,
      `${fieldLabel} exceeds supported numeric bounds`
    );
  }

  const roundedPaise = Math.round(Number(scaled.toPrecision(12)));
  if (Math.abs(scaled - roundedPaise) > 1e-6) {
    throw new PricingValidationError(
      errorCode,
      `${fieldLabel} cannot have more than two decimal places`
    );
  }

  if (!Number.isSafeInteger(roundedPaise) || roundedPaise <= 0) {
    throw new PricingValidationError(
      errorCode,
      `${fieldLabel} must convert to a positive safe integer in paise`
    );
  }

  return roundedPaise;
}

/**
 * Resolves authoritative product pricing.
 * - When onSale === "Yes", priceDrop is the final discounted selling price.
 * - When onSale === "No", price is the selling price (priceDrop is ignored).
 * Never silently falls back to another price when the selected field is invalid.
 */
export function resolveProductPrice(product: ProductPricingInput): ResolvedProductPrice {
  if (!product || typeof product !== 'object') {
    throw new PricingValidationError(
      'INVALID_PRODUCT_PRICING',
      'Product pricing data is required'
    );
  }

  if (product.onSale === 'Yes') {
    const amountPaise = rupeesToPaise(
      product.priceDrop,
      'Product sale price (priceDrop)',
      'INVALID_PRODUCT_PRICING'
    );
    return {
      amountRupees: amountPaise / 100,
      amountPaise,
      priceSource: 'priceDrop',
      onSale: 'Yes',
    };
  }

  if (product.onSale === 'No') {
    const amountPaise = rupeesToPaise(
      product.price,
      'Product price',
      'INVALID_PRODUCT_PRICING'
    );
    return {
      amountRupees: amountPaise / 100,
      amountPaise,
      priceSource: 'price',
      onSale: 'No',
    };
  }

  throw new PricingValidationError(
    'INVALID_PRODUCT_PRICING',
    'Product onSale flag must be "Yes" or "No"'
  );
}

/**
 * Resolves UI product display pricing using the exact same onSale / price / priceDrop rules
 * as server-side checkout pricing without throwing on malformed catalog data.
 */
export function getProductDisplayPrice(product: ProductPricingInput): ProductDisplayPrice {
  if (!product || typeof product !== 'object') {
    return { sellingPrice: null, originalPrice: null, isOnSale: false };
  }

  const isOnSale = product.onSale === 'Yes';
  const normalizedInput: ProductPricingInput = {
    onSale: isOnSale ? 'Yes' : 'No',
    price: product.price,
    priceDrop: product.priceDrop,
  };

  try {
    const resolved = resolveProductPrice(normalizedInput);
    const hasPositiveOriginal =
      typeof product.price === 'number' &&
      Number.isFinite(product.price) &&
      product.price > 0;

    return {
      sellingPrice: resolved.amountRupees,
      originalPrice: isOnSale && hasPositiveOriginal ? (product.price as number) : null,
      isOnSale,
    };
  } catch {
    return {
      sellingPrice: null,
      originalPrice: null,
      isOnSale,
    };
  }
}

/**
 * Resolves authoritative course pricing.
 * Ensures originalPrice and discountedPrice are positive finite numbers and
 * discountedPrice does not exceed originalPrice.
 */
export function resolveCoursePrice(course: CoursePricingInput): ResolvedCoursePrice {
  if (!course || typeof course !== 'object') {
    throw new PricingValidationError(
      'INVALID_COURSE_PRICING',
      'Course pricing data is required'
    );
  }

  const originalPricePaise = rupeesToPaise(
    course.originalPrice,
    'Course originalPrice',
    'INVALID_COURSE_PRICING'
  );
  const amountPaise = rupeesToPaise(
    course.discountedPrice,
    'Course discountedPrice',
    'INVALID_COURSE_PRICING'
  );

  if (amountPaise > originalPricePaise) {
    throw new PricingValidationError(
      'INVALID_COURSE_PRICING',
      'Course discountedPrice cannot exceed originalPrice'
    );
  }

  return {
    amountRupees: amountPaise / 100,
    amountPaise,
    originalPriceRupees: originalPricePaise / 100,
    originalPricePaise,
  };
}

/**
 * Looks up a static Reiki or Astrology service by ID and validates that it is purchasable.
 */
export function resolveServicePrice(serviceId: unknown): ResolvedServicePrice {
  const service = getServiceById(serviceId);

  if (typeof service.price !== 'number' || !Number.isFinite(service.price) || service.price <= 0) {
    throw new PricingValidationError(
      'SERVICE_NOT_PURCHASABLE',
      `Service "${service.id}" is not available for online purchase`
    );
  }

  const amountPaise = rupeesToPaise(
    service.price,
    `Service price (${service.id})`,
    'INVALID_AMOUNT'
  );

  return {
    serviceId: service.id,
    name: service.name,
    domain: service.domain,
    categoryKey: service.categoryKey,
    amountRupees: amountPaise / 100,
    amountPaise,
  };
}

/**
 * Validates and resolves authoritative checkout pricing for a Service document loaded from MongoDB.
 */
export function resolveDbServicePrice(
  service: DbServicePricingInput,
  options: ResolveDbServicePriceOptions
): ResolvedDbServicePrice {
  const catalogId = typeof service.catalogId === 'string' ? service.catalogId.trim() : '';
  const mongoId =
    service._id !== undefined && service._id !== null ? String(service._id).trim() : '';
  const resolvedId = catalogId || mongoId || 'unknown';

  if (options.requireActive !== false && service.isActive !== true) {
    throw new PricingValidationError(
      'SERVICE_NOT_PURCHASABLE',
      `Service "${resolvedId}" is not currently active`
    );
  }

  if (service.category !== options.expectedCategory) {
    throw new PricingValidationError(
      'SERVICE_NOT_PURCHASABLE',
      `Service "${resolvedId}" does not match expected category "${options.expectedCategory}"`
    );
  }

  const title = typeof service.title === 'string' ? service.title.trim() : '';
  if (!title) {
    throw new PricingValidationError(
      'SERVICE_NOT_PURCHASABLE',
      `Service "${resolvedId}" is missing a valid title`
    );
  }

  const mode = resolveNormalizedPricingMode(service.pricingMode, service.price);
  if (
    mode !== 'fixed' ||
    typeof service.price !== 'number' ||
    !Number.isFinite(service.price) ||
    service.price <= 0
  ) {
    throw new PricingValidationError(
      'SERVICE_NOT_PURCHASABLE',
      `Service "${resolvedId}" is not available for online purchase`
    );
  }

  const amountPaise = rupeesToPaise(
    service.price,
    `Service price (${resolvedId})`,
    'INVALID_AMOUNT'
  );

  return {
    serviceId: resolvedId,
    name: title,
    category: options.expectedCategory,
    categoryKey: CATEGORY_TO_PAYMENT_KEY[options.expectedCategory],
    amountRupees: amountPaise / 100,
    amountPaise,
  };
}
