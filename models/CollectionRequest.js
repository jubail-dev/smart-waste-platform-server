
import mongoose from "mongoose";

const wasteItemSchema = new mongoose.Schema(
  {
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WasteCategory",
      required: true,
    },

    categoryName: {
      type: String,
      required: true,
      trim: true,
    },

    pricePerKg: {
      type: Number,
      required: true,
      min: 0,
    },

    estimatedWeightKg: {
      type: Number,
      required: true,
      min: 0.01,
    },

    actualWeightKg: {
      type: Number,
      min: 0,
      default: null,
    },

    description: {
      type: String,
      trim: true,
      default: "",
    },

    wasteImage: {
      type: String,
      default: "",
    },
  },
  { _id: true }
);

const collectionRequestSchema = new mongoose.Schema(
  {
    requestNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    customer: {
      type: String,
      required: true,
      index: true,
    },

    items: {
      type: [wasteItemSchema],
      required: true,
      validate: {
        validator: (items) => items.length > 0,
        message: "At least one waste category is required",
      },
    },

    area: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CollectionArea",
      required: true,
    },

    areaName: {
      type: String,
      required: true,
      trim: true,
    },

    pickupAddress: {
      type: String,
      required: true,
      trim: true,
    },

    preferredPickupDate: {
      type: Date,
      required: true,
    },

    preferredTimeSlot: {
      type: String,
      required: true,
      trim: true,
    },

    additionalInstructions: {
      type: String,
      trim: true,
      default: "",
    },

    estimatedFee: {
      type: Number,
      required: true,
      min: 0,
    },

    finalFee: {
      type: Number,
      min: 0,
      default: null,
    },

    assignedOperator: {
      type: String,
      default: null,
      index: true,
    },

    scheduledPickupDate: {
      type: Date,
      default: null,
    },

    scheduledTimeSlot: {
      type: String,
      default: "",
    },

    collectionProofImage: {
      type: String,
      default: "",
    },

    collectionNotes: {
      type: String,
      default: "",
    },

    collectionDate: {
      type: Date,
      default: null,
    },

    status: {
      type: String,
      enum: [
        "REQUESTED",
        "APPROVED",
        "REJECTED",
        "SCHEDULED",
        "COLLECTED",
        "AWAITING_PAYMENT",
        "PAID",
        "COMPLETED",
        "CANCELLED",
      ],
      default: "REQUESTED",
    },

    status: {
      type: String,
      enum: [
        "REQUESTED",
        "APPROVED",
        "REJECTED",
        "SCHEDULED",
        "COLLECTED",
        "AWAITING_PAYMENT",
        "PAID",
        "COMPLETED",
        "CANCELLED",
      ],
      default: "REQUESTED",
    },

    statusHistory: {
      type: [
        new mongoose.Schema(
          {
            status: {
              type: String,
              enum: [
                "REQUESTED",
                "APPROVED",
                "REJECTED",
                "SCHEDULED",
                "COLLECTED",
                "AWAITING_PAYMENT",
                "PAID",
                "COMPLETED",
                "CANCELLED",
              ],
              required: true,
            },
            changedAt: {
              type: Date,
              default: Date.now,
              required: true,
            },
            note: {
              type: String,
              trim: true,
              default: "",
            },
          },
          { _id: false }
        ),
      ],
      default: [],
    },

    paymentStatus: {
      type: String,
      enum: ["UNPAID", "PENDING", "PAID", "FAILED"],
      default: "UNPAID",
    },
  },
  {
    timestamps: true,
  }
);

collectionRequestSchema.pre("save", function (next) {
  if (this.isNew) {
    if (!this.statusHistory.length) {
      this.statusHistory.push({
        status: this.status,
        changedAt: this.createdAt || new Date(),
        note: "Collection request submitted",
      });
    }
  } else if (this.isModified("status")) {
    this.statusHistory.push({
      status: this.status,
      changedAt: new Date(),
      note: "Request status updated",
    });
  }

  next();
});

const CollectionRequest = mongoose.model(
  "CollectionRequest",
  collectionRequestSchema
);

export default CollectionRequest;
