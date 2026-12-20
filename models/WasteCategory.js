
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

    acceptedWasteExamples: {
      type: [
        {
          type: String,
          trim: true,
          maxlength: [60, "Each accepted waste example must be 60 characters or fewer"],
        },
      ],
      default: [],
      validate: {
        validator: (examples) => examples.length <= 20,
        message: "A category can have at most 20 accepted waste examples",
      },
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
