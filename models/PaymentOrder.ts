import mongoose, { Schema, Document, Model, Types } from "mongoose";
import { PAYMENT_ITEM_TYPES, type PaymentItemType } from "./Payment";

export const PAYMENT_ORDER_STATUSES = ["CREATED", "PAID", "FAILED"] as const;

export type PaymentOrderStatus = (typeof PAYMENT_ORDER_STATUSES)[number];

export interface IPaymentOrder extends Document {
  orderId: string;
  userId: Types.ObjectId;
  userEmail: string;
  itemType: PaymentItemType;
  itemId: string;
  amountPaise: number;
  amountRupees: number;
  currency: string;
  status: PaymentOrderStatus;
  paymentId?: string;
  reconciledAt?: Date;
  lastReconciledAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const PaymentOrderSchema = new Schema<IPaymentOrder>(
  {
    orderId: {
      type: String,
      required: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    userEmail: {
      type: String,
      required: true,
      trim: true,
    },
    itemType: {
      type: String,
      enum: PAYMENT_ITEM_TYPES,
      required: true,
    },
    itemId: {
      type: String,
      required: true,
      trim: true,
    },
    amountPaise: {
      type: Number,
      required: true,
    },
    amountRupees: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      required: true,
      default: "INR",
    },
    status: {
      type: String,
      enum: PAYMENT_ORDER_STATUSES,
      required: true,
      default: "CREATED",
    },
    paymentId: {
      type: String,
      required: false,
    },
    reconciledAt: {
      type: Date,
      required: false,
    },
    lastReconciledAt: {
      type: Date,
      required: false,
    },
  },
  {
    timestamps: true,
  }
);

PaymentOrderSchema.index({ orderId: 1 }, { unique: true });
PaymentOrderSchema.index({ status: 1, lastReconciledAt: 1, createdAt: 1 });

const existingPaymentOrderModel = mongoose.models.PaymentOrder as
  | Model<IPaymentOrder>
  | undefined;
if (existingPaymentOrderModel) {
  const itemTypePath = existingPaymentOrderModel.schema.path("itemType") as
    | { enumValues?: string[] }
    | undefined;
  if (
    !itemTypePath ||
    !Array.isArray(itemTypePath.enumValues) ||
    !itemTypePath.enumValues.includes("yoga-service")
  ) {
    existingPaymentOrderModel.schema.add({
      itemType: {
        type: String,
        enum: PAYMENT_ITEM_TYPES,
        required: true,
      },
    });
  }
}

export default existingPaymentOrderModel ||
  mongoose.model<IPaymentOrder>("PaymentOrder", PaymentOrderSchema);
