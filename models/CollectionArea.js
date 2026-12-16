
import mongoose from "mongoose";

const collectionAreaSchema = new mongoose.Schema(
  {
    areaName: {
      type: String,
      required: [true, "Area name is required"],
      trim: true,
    },

    cityOrDistrict: {
      type: String,
      required: [true, "City or district is required"],
      trim: true,
    },

    description: {
      type: String,
      required: [true, "Area description is required"],
      trim: true,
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

const CollectionArea = mongoose.model(
  "CollectionArea",
  collectionAreaSchema
);

export default CollectionArea;
