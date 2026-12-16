
import mongoose from "mongoose";

const recyclingRecordSchema = new mongoose.Schema(
  {
    collectionRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CollectionRequest",
      required: true,
      index: true,
    },

    wasteCategory: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WasteCategory",
      required: true,
    },

    categoryName: {
      type: String,
      required: true,
      trim: true,
    },

    actualWeightKg: {
      type: Number,
      required: true,
      min: [0, "Actual weight cannot be negative"],
    },

    recyclableWeightKg: {
      type: Number,
      required: true,
      min: [0, "Recyclable weight cannot be negative"],
    },

    nonRecyclableWeightKg: {
      type: Number,
      required: true,
      min: [0, "Non-recyclable weight cannot be negative"],
    },

    recyclingCenter: {
      type: String,
      trim: true,
      default: "",
    },

    notes: {
      type: String,
      trim: true,
      default: "",
    },

    processingStatus: {
      type: String,
      enum: ["PENDING", "PROCESSED"],
      default: "PENDING",
    },

    processedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const RecyclingRecord = mongoose.model(
  "RecyclingRecord",
  recyclingRecordSchema
);

export default RecyclingRecord;
