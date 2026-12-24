import mongoose, { Schema, Document } from "mongoose";

export const WEBHOOK_EVENT_STATUSES = ["PROCESSED", "IGNORED"] as const;

export type WebhookEventStatus = (typeof WEBHOOK_EVENT_STATUSES)[number];

export interface IWebhookEvent extends Document {
  eventId: string;
  eventType: string;
  orderId?: string;
  paymentId?: string;
  status: WebhookEventStatus;
  processedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export const WebhookEventSchema = new Schema<IWebhookEvent>(
  {
    eventId: {
      type: String,
      required: true,
      trim: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
    orderId: {
      type: String,
      required: false,
      trim: true,
    },
    paymentId: {
      type: String,
      required: false,
      trim: true,
    },
    status: {
      type: String,
      enum: WEBHOOK_EVENT_STATUSES,
      required: true,
      default: "PROCESSED",
    },
    processedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

WebhookEventSchema.index({ eventId: 1 }, { unique: true });

export default mongoose.models.WebhookEvent ||
  mongoose.model<IWebhookEvent>("WebhookEvent", WebhookEventSchema);
