
import mongoose from "mongoose";

const wasteCategorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Category name is required"],
      unique: true,
      trim: true,
    },

    description: {
      type: String,
      required: [true, "Category description is required"],
      trim: true,
    },

    image: {
      type: String,
      required: [true, "Category image is required"],
    },

    pricePerKg: {
      type: Number,
      required: [true, "Price per kg is required"],
      min: [0, "Price cannot be negative"],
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

const WasteCategory = mongoose.model(
  "WasteCategory",
  wasteCategorySchema
);

export default WasteCategory;
