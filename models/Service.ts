import mongoose, { Document, Model, Schema } from 'mongoose';

export interface IService extends Document {
  title: string;
  category: string;
  subcategory: string;
  description: string;
  price: number;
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
  price: number;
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
    price: {
      type: Number,
      required: true,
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
  }
);

// Compound index supporting category + subcategory filtering sorted newest first
ServiceSchema.index({ category: 1, subcategory: 1, createdAt: -1 });
// Index supporting active/inactive status filtering sorted newest first
ServiceSchema.index({ isActive: 1, createdAt: -1 });

const Service: Model<IService> =
  mongoose.models.Service || mongoose.model<IService>('Service', ServiceSchema);

export default Service;
