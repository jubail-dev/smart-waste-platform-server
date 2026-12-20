import express from "express";
import WasteCategory from "../models/WasteCategory.js";

const router = express.Router();

// Public endpoint for the marketing website.
// Only active categories are exposed; administrative routes remain protected.
router.get("/waste-categories", async (req, res) => {
  try {
    const categories = await WasteCategory.find({ isActive: true })
      .select("name description image pricePerKg acceptedWasteExamples")
      .sort({ name: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Active waste categories retrieved successfully.",
      data: categories,
    });
  } catch (error) {
    console.error("Public waste categories error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve waste categories.",
    });
  }
});

export default router;
