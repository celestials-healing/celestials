import mongoose, { Schema, Document, Types } from "mongoose";

export const PAYMENT_ITEM_TYPES = [
  "product",
  "course",
  "reiki-service",
  "astrology-service",
] as const;

export type PaymentItemType = (typeof PAYMENT_ITEM_TYPES)[number];

export interface IPayment extends Document {
  orderId: string;
  paymentId: string;
  amount: number;
  userId?: Types.ObjectId;
  userEmail: string;
  userName: string;
  itemType?: PaymentItemType;
  itemId?: string;
  status: string;
  createdAt: Date;
}

export const PaymentSchema: Schema = new Schema({
  orderId: { type: String, required: true },
  paymentId: { type: String, required: true },
  amount: { type: Number, required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: false },
  userEmail: { type: String, required: true },
  userName: { type: String, required: true },
  itemType: {
    type: String,
    enum: PAYMENT_ITEM_TYPES,
    required: false,
  },
  itemId: { type: String, required: false },
  status: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});

PaymentSchema.index({ paymentId: 1 }, { unique: true });
PaymentSchema.index(
  { orderId: 1 },
  { unique: true, partialFilterExpression: { status: "SUCCESS" } }
);

export default mongoose.models.Payment ||
  mongoose.model<IPayment>("Payment", PaymentSchema);
