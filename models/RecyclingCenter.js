import mongoose from "mongoose";

const recyclingCenterSchema = new mongoose.Schema(
  {
    centerName: { type: String, required: true, trim: true, unique: true, maxlength: 120 },
    address: { type: String, trim: true, default: "", maxlength: 300 },
    cityOrDistrict: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, default: "", maxlength: 500 },
    contactPhone: { type: String, trim: true, default: "", maxlength: 30 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const RecyclingCenter = mongoose.model("RecyclingCenter", recyclingCenterSchema);

export default RecyclingCenter;
