import mongoose from "mongoose";

const stripeWebhookEventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
  },
  { timestamps: true }
);

const StripeWebhookEvent = mongoose.model(
  "StripeWebhookEvent",
  stripeWebhookEventSchema
);

export default StripeWebhookEvent;
