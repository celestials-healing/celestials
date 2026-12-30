import mongoose, { Schema, Document, Model, Types } from "mongoose";

export const PAYMENT_ITEM_TYPES = [
  "product",
  "course",
  "reiki-service",
  "astrology-service",
  "yoga-service",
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
  confirmationEmailSentAt?: Date;
  adminSeenAt?: Date;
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
  confirmationEmailSentAt: { type: Date, required: false },
  adminSeenAt: { type: Date, required: false },
  createdAt: { type: Date, default: Date.now },
});

PaymentSchema.index({ paymentId: 1 }, { unique: true });
PaymentSchema.index(
  { orderId: 1 },
  { unique: true, partialFilterExpression: { status: "SUCCESS" } }
);

const existingPaymentModel = mongoose.models.Payment as Model<IPayment> | undefined;
if (existingPaymentModel) {
  if (!existingPaymentModel.schema.path("adminSeenAt")) {
    existingPaymentModel.schema.add({ adminSeenAt: { type: Date, required: false } });
  }
  const itemTypePath = existingPaymentModel.schema.path("itemType") as
    | { enumValues?: string[] }
    | undefined;
  if (
    !itemTypePath ||
    !Array.isArray(itemTypePath.enumValues) ||
    !itemTypePath.enumValues.includes("yoga-service")
  ) {
    existingPaymentModel.schema.add({
      itemType: {
        type: String,
        enum: PAYMENT_ITEM_TYPES,
        required: false,
      },
    });
  }
}

export default existingPaymentModel ||
  mongoose.model<IPayment>("Payment", PaymentSchema);
