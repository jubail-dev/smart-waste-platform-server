
import express from "express";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import WasteCategory from "../models/WasteCategory.js";
import CollectionArea from "../models/CollectionArea.js";
import CollectionRequest from "../models/CollectionRequest.js";

const router = express.Router();

// Admin-only access
router.use(verifyToken, verifyRole("ADMIN"));

// ----------------------------------
// WASTE CATEGORY MANAGEMENT
// ----------------------------------

// Get all categories
router.get("/categories", async (req, res) => {
  try {
    const categories = await WasteCategory.find()
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Categories retrieved successfully.",
      data: categories,
    });
  } catch (error) {
    console.error("Get categories error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve categories.",
    });
  }
});

// Create category
router.post("/categories", async (req, res) => {
  try {
    const { name, description, image, pricePerKg, isActive } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof description !== "string" ||
      !description.trim() ||
      typeof image !== "string" ||
      !image.trim() ||
      pricePerKg === undefined ||
      !Number.isFinite(Number(pricePerKg)) ||
      Number(pricePerKg) < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide valid category information.",
      });
    }

    const category = await WasteCategory.create({
      name: name.trim(),
      description: description.trim(),
      image: image.trim(),
      pricePerKg: Number(pricePerKg),
      isActive: typeof isActive === "boolean" ? isActive : true,
    });

    return res.status(201).json({
      success: true,
      message: "Category created successfully.",
      data: category,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A category with this name already exists.",
      });
    }

    console.error("Create category error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create category.",
    });
  }
});

// Update category
router.put("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    const { name, description, image, pricePerKg, isActive } = req.body;
    const updates = {};

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Category name is invalid.",
        });
      }
      updates.name = name.trim();
    }

    if (description !== undefined) {
      if (typeof description !== "string" || !description.trim()) {
        return res.status(400).json({
          success: false,
          message: "Category description is invalid.",
        });
      }
      updates.description = description.trim();
    }

    if (image !== undefined) {
      if (typeof image !== "string" || !image.trim()) {
        return res.status(400).json({
          success: false,
          message: "Category image is invalid.",
        });
      }
      updates.image = image.trim();
    }

    if (pricePerKg !== undefined) {
      if (
        !Number.isFinite(Number(pricePerKg)) ||
        Number(pricePerKg) < 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Price per kg is invalid.",
        });
      }
      updates.pricePerKg = Number(pricePerKg);
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "Active status must be true or false.",
        });
      }
      updates.isActive = isActive;
    }

    const category = await WasteCategory.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Category updated successfully.",
      data: category,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A category with this name already exists.",
      });
    }

    console.error("Update category error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update category.",
    });
  }
});

// Delete category or deactivate if already used
router.delete("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    const category = await WasteCategory.findById(id);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    const isUsed = await CollectionRequest.exists({
      "items.category": category._id,
    });

    if (isUsed) {
      category.isActive = false;
      await category.save();

      return res.status(200).json({
        success: true,
        message: "Category is already used and has been deactivated.",
        data: category,
      });
    }

    await WasteCategory.findByIdAndDelete(id);

    return res.status(200).json({
      success: true,
      message: "Category deleted successfully.",
    });
  } catch (error) {
    console.error("Delete category error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete category.",
    });
  }
});

// ----------------------------------
// COLLECTION AREA MANAGEMENT
// ----------------------------------

// Get all collection areas
router.get("/areas", async (req, res) => {
  try {
    const areas = await CollectionArea.find()
      .sort({ cityOrDistrict: 1, areaName: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Collection areas retrieved successfully.",
      data: areas,
    });
  } catch (error) {
    console.error("Get areas error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve collection areas.",
    });
  }
});

// Create collection area
router.post("/areas", async (req, res) => {
  try {
    const { areaName, cityOrDistrict, description, isActive } = req.body;

    if (
      typeof areaName !== "string" ||
      !areaName.trim() ||
      typeof cityOrDistrict !== "string" ||
      !cityOrDistrict.trim() ||
      typeof description !== "string" ||
      !description.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide valid collection area information.",
      });
    }

    const area = await CollectionArea.create({
      areaName: areaName.trim(),
      cityOrDistrict: cityOrDistrict.trim(),
      description: description.trim(),
      isActive: typeof isActive === "boolean" ? isActive : true,
    });

    return res.status(201).json({
      success: true,
      message: "Collection area created successfully.",
      data: area,
    });
  } catch (error) {
    console.error("Create area error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create collection area.",
    });
  }
});

// Update collection area
router.put("/areas/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid collection area ID.",
      });
    }

    const { areaName, cityOrDistrict, description, isActive } = req.body;
    const updates = {};

    if (areaName !== undefined) {
      if (typeof areaName !== "string" || !areaName.trim()) {
        return res.status(400).json({
          success: false,
          message: "Area name is invalid.",
        });
      }
      updates.areaName = areaName.trim();
    }

    if (cityOrDistrict !== undefined) {
      if (typeof cityOrDistrict !== "string" || !cityOrDistrict.trim()) {
        return res.status(400).json({
          success: false,
          message: "City or district is invalid.",
        });
      }
      updates.cityOrDistrict = cityOrDistrict.trim();
    }

    if (description !== undefined) {
      if (typeof description !== "string" || !description.trim()) {
        return res.status(400).json({
          success: false,
          message: "Area description is invalid.",
        });
      }
      updates.description = description.trim();
    }

    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        return res.status(400).json({
          success: false,
          message: "Active status must be true or false.",
        });
      }
      updates.isActive = isActive;
    }

    const area = await CollectionArea.findByIdAndUpdate(
      id,
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!area) {
      return res.status(404).json({
        success: false,
        message: "Collection area not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Collection area updated successfully.",
      data: area,
    });
  } catch (error) {
    console.error("Update area error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update collection area.",
    });
  }
});

// Delete area or deactivate if already used
router.delete("/areas/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid collection area ID.",
      });
    }

    const area = await CollectionArea.findById(id);

    if (!area) {
      return res.status(404).json({
        success: false,
        message: "Collection area not found.",
      });
    }

    const isUsed = await CollectionRequest.exists({
      area: area._id,
    });

    if (isUsed) {
      area.isActive = false;
      await area.save();

      return res.status(200).json({
        success: true,
        message: "Area is already used and has been deactivated.",
        data: area,
      });
    }

    await CollectionArea.findByIdAndDelete(id);

    return res.status(200).json({
      success: true,
      message: "Collection area deleted successfully.",
    });
  } catch (error) {
    console.error("Delete area error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete collection area.",
    });
  }
});

export default router;
