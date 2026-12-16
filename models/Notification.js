
import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: String,
      required: true,
      index: true,
    },

    recipientRole: {
      type: String,
      enum: ["ADMIN", "OPERATOR", "CUSTOMER"],
      required: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    message: {
      type: String,
      required: true,
      trim: true,
    },

    type: {
      type: String,
      enum: [
        "REQUEST",
        "PAYMENT",
        "COLLECTION",
        "RECYCLING",
        "SYSTEM",
      ],
      default: "SYSTEM",
    },

    relatedRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CollectionRequest",
      default: null,
    },

    isRead: {
      type: Boolean,
      default: false,
    },

    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const Notification = mongoose.model(
  "Notification",
  notificationSchema
);

export default Notification;
