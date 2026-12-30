import mongoose, { Document, Model, Schema } from 'mongoose';

export const SERVICE_PRICING_MODES = ['fixed', 'contact', 'coming_soon'] as const;
export type ServicePricingMode = (typeof SERVICE_PRICING_MODES)[number];

export const SERVICE_CATALOG_ID_INDEX_KEY = { catalogId: 1 } as const;
export const SERVICE_CATALOG_ID_INDEX_OPTIONS = {
  name: 'service_catalog_id_partial_unique',
  unique: true,
  partialFilterExpression: { catalogId: { $type: 'string' } },
} as const;

export const SERVICE_PUBLIC_CATEGORY_INDEX_KEY = {
  isActive: 1,
  category: 1,
  sortOrder: 1,
  createdAt: 1,
} as const;

export interface IService extends Document {
  title: string;
  category: string;
  subcategory: string;
  description: string;
  pricingMode?: ServicePricingMode;
  price: number;
  duration?: string;
  level?: string;
  features?: string[];
  catalogId?: string;
  sortOrder?: number;
  imageUrls: string[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IServiceLean {
  _id: mongoose.Types.ObjectId | string;
  title: string;
  category: string;
  subcategory: string;
  description: string;
  pricingMode?: ServicePricingMode | string;
  price: number;
  duration?: string;
  level?: string;
  features?: string[];
  catalogId?: string;
  sortOrder?: number;
  imageUrls?: string[];
  isActive: boolean;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export const ServiceSchema = new Schema<IService>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
    },
    subcategory: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    pricingMode: {
      type: String,
      enum: SERVICE_PRICING_MODES,
      default: 'fixed',
    },
    price: {
      type: Number,
      required: true,
    },
    duration: {
      type: String,
      trim: true,
      default: '',
    },
    level: {
      type: String,
      trim: true,
      default: '',
    },
    features: {
      type: [String],
      default: [],
    },
    // Optional stable catalog identifier (system-controlled for seeded services; omitted on admin-created rows)
    catalogId: {
      type: String,
      trim: true,
      required: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    imageUrls: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    // Keep autoIndex disabled so new index declarations are never created automatically on startup.
    autoIndex: false,
  }
);

// Compound index supporting category + subcategory filtering sorted newest first
ServiceSchema.index({ category: 1, subcategory: 1, createdAt: -1 });
// Index supporting active/inactive status filtering sorted newest first
ServiceSchema.index({ isActive: 1, createdAt: -1 });
// Prepared index declarations (applied via separately approved index provisioning phase)
ServiceSchema.index(SERVICE_PUBLIC_CATEGORY_INDEX_KEY);
ServiceSchema.index(SERVICE_CATALOG_ID_INDEX_KEY, SERVICE_CATALOG_ID_INDEX_OPTIONS);

const Service: Model<IService> =
  mongoose.models.Service || mongoose.model<IService>('Service', ServiceSchema);

export default Service;
