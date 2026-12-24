import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IRateLimitBucket extends Document {
  keyHash: string;
  namespace: string;
  count: number;
  resetAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const RateLimitBucketSchema = new Schema<IRateLimitBucket>(
  {
    keyHash: {
      type: String,
      required: true,
    },
    namespace: {
      type: String,
      required: true,
      trim: true,
    },
    count: {
      type: Number,
      required: true,
      default: 1,
    },
    resetAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

RateLimitBucketSchema.index({ keyHash: 1 }, { unique: true });
// Automatically purge expired rate-limit windows in MongoDB
RateLimitBucketSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

const RateLimitBucket: Model<IRateLimitBucket> =
  mongoose.models.RateLimitBucket ||
  mongoose.model<IRateLimitBucket>('RateLimitBucket', RateLimitBucketSchema);

export default RateLimitBucket;
