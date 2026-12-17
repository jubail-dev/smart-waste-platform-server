import express from "express";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import WasteCategory from "../models/WasteCategory.js";
import CollectionArea from "../models/CollectionArea.js";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";
import RecyclingRecord from "../models/RecyclingRecord.js";

const router = express.Router();

// All admin endpoints require a valid JWT and an ADMIN role.
router.use(verifyToken, verifyRole("ADMIN"));

// Admin dashboard overview and aggregation statistics.
router.get("/dashboard", async (req, res) => {
  try {
    const users = mongoose.connection.collection("user");
    const requests = mongoose.connection.collection("collectionrequests");
    const payments = mongoose.connection.collection("payments");
    const recyclingRecords = mongoose.connection.collection("recyclingrecords");

    const [
      totalCustomers,
      totalOperators,
      totalRequests,
      pendingRequests,
      scheduledPickups,
      completedRequests,
      wasteTotals,
      recycledTotals,
      revenueTotals,
      monthlyRequests,
      monthlyRevenue,
      categoryDistribution,
      statusDistribution,
    ] = await Promise.all([
      users.countDocuments({ role: "CUSTOMER" }),
      users.countDocuments({ role: "OPERATOR" }),
      CollectionRequest.countDocuments(),
      CollectionRequest.countDocuments({ status: { $in: ["REQUESTED", "APPROVED"] } }),
      CollectionRequest.countDocuments({ status: "SCHEDULED" }),
      CollectionRequest.countDocuments({ status: "COMPLETED" }),
      requests.aggregate([
        { $unwind: "$items" },
        { $match: { "items.actualWeightKg": { $gt: 0 } } },
        { $group: { _id: null, total: { $sum: "$items.actualWeightKg" } } },
      ]).toArray(),
      recyclingRecords.aggregate([
        { $group: {
          _id: null,
          recyclable: { $sum: "$recyclableWeightKg" },
          nonRecyclable: { $sum: "$nonRecyclableWeightKg" },
        } },
      ]).toArray(),
      payments.aggregate([
        { $match: { status: "PAID" } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]).toArray(),
      requests.aggregate([
        { $match: { createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1) } } },
        { $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          count: { $sum: 1 },
        } },
        { $sort: { _id: 1 } },
      ]).toArray(),
      payments.aggregate([
        { $match: { status: "PAID", createdAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1) } } },
        { $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          total: { $sum: "$amount" },
        } },
        { $sort: { _id: 1 } },
      ]).toArray(),
      requests.aggregate([
        { $unwind: "$items" },
        { $group: {
          _id: "$items.categoryName",
          weight: { $sum: { $ifNull: ["$items.actualWeightKg", "$items.estimatedWeightKg"] } },
          count: { $sum: 1 },
        } },
        { $sort: { weight: -1 } },
        { $limit: 8 },
      ]).toArray(),
      requests.aggregate([
        { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]).toArray(),
    ]);

    const recycledWeight = recycledTotals[0]?.recyclable ?? 0;
    const nonRecyclableWeight = recycledTotals[0]?.nonRecyclable ?? 0;

    return res.status(200).json({
      success: true,
      message: "Admin dashboard statistics retrieved successfully.",
      data: {
        statistics: {
          totalCustomers,
          totalOperators,
          totalRequests,
          pendingRequests,
          scheduledPickups,
          completedRequests,
          totalWasteCollected: wasteTotals[0]?.total ?? 0,
          totalRecycledWaste: recycledWeight,
          totalRevenue: revenueTotals[0]?.total ?? 0,
        },
        charts: {
          monthlyRequests,
          monthlyRevenue,
          categoryDistribution,
          recycling: [
            { name: "Recyclable", weight: recycledWeight },
            { name: "Non-recyclable", weight: nonRecyclableWeight },
          ],
          statusDistribution,
        },
      },
    });
  } catch (error) {
    console.error("Admin dashboard error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve admin dashboard statistics.",
    });
  }
});

// ----------------------------------
// WASTE CATEGORY MANAGEMENT
// ----------------------------------

// Get all categories
router.get("/categories", async (req, res) => {
  try {
    const categories = await WasteCategory.find().sort({ createdAt: -1 }).lean();
    return res.status(200).json({
      success: true,
      message: "Categories retrieved successfully.",
      data: categories,
    });
  } catch (error) {
    console.error("Get categories error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve categories." });
  }
});

// Create category
router.post("/categories", async (req, res) => {
  try {
    const { name, description, image, pricePerKg, isActive } = req.body;
    if (
      typeof name !== "string" || !name.trim() ||
      typeof description !== "string" || !description.trim() ||
      typeof image !== "string" || !image.trim() ||
      pricePerKg === undefined || !Number.isFinite(Number(pricePerKg)) ||
      Number(pricePerKg) < 0
    ) {
      return res.status(400).json({ success: false, message: "Please provide valid category information." });
    }
    const category = await WasteCategory.create({
      name: name.trim(),
      description: description.trim(),
      image: image.trim(),
      pricePerKg: Number(pricePerKg),
      isActive: typeof isActive === "boolean" ? isActive : true,
    });
    return res.status(201).json({ success: true, message: "Category created successfully.", data: category });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "A category with this name already exists." });
    }
    console.error("Create category error:", error);
    return res.status(500).json({ success: false, message: "Failed to create category." });
  }
});

// Update category
router.put("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid category ID." });
    }
    const { name, description, image, pricePerKg, isActive } = req.body;
    const updates = {};
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) return res.status(400).json({ success: false, message: "Category name is invalid." });
      updates.name = name.trim();
    }
    if (description !== undefined) {
      if (typeof description !== "string" || !description.trim()) return res.status(400).json({ success: false, message: "Category description is invalid." });
      updates.description = description.trim();
    }
    if (image !== undefined) {
      if (typeof image !== "string" || !image.trim()) return res.status(400).json({ success: false, message: "Category image is invalid." });
      updates.image = image.trim();
    }
    if (pricePerKg !== undefined) {
      if (!Number.isFinite(Number(pricePerKg)) || Number(pricePerKg) < 0) return res.status(400).json({ success: false, message: "Price per kg is invalid." });
      updates.pricePerKg = Number(pricePerKg);
    }
    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") return res.status(400).json({ success: false, message: "Active status must be true or false." });
      updates.isActive = isActive;
    }
    const category = await WasteCategory.findByIdAndUpdate(id, { $set: updates }, { new: true, runValidators: true });
    if (!category) return res.status(404).json({ success: false, message: "Category not found." });
    return res.status(200).json({ success: true, message: "Category updated successfully.", data: category });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A category with this name already exists." });
    console.error("Update category error:", error);
    return res.status(500).json({ success: false, message: "Failed to update category." });
  }
});

// Delete unused categories; deactivate categories already referenced by requests.
router.delete("/categories/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid category ID." });
    const category = await WasteCategory.findById(id);
    if (!category) return res.status(404).json({ success: false, message: "Category not found." });
    const isUsed = await CollectionRequest.exists({ "items.category": category._id });
    if (isUsed) {
      category.isActive = false;
      await category.save();
      return res.status(200).json({ success: true, message: "Category is already used and has been deactivated.", data: category });
    }
    await WasteCategory.findByIdAndDelete(id);
    return res.status(200).json({ success: true, message: "Category deleted successfully." });
  } catch (error) {
    console.error("Delete category error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete category." });
  }
});

// ----------------------------------
// COLLECTION AREA MANAGEMENT
// ----------------------------------

// Get all collection areas
router.get("/areas", async (req, res) => {
  try {
    const areas = await CollectionArea.find().sort({ cityOrDistrict: 1, areaName: 1 }).lean();
    return res.status(200).json({ success: true, message: "Collection areas retrieved successfully.", data: areas });
  } catch (error) {
    console.error("Get areas error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve collection areas." });
  }
});

// Create collection area
router.post("/areas", async (req, res) => {
  try {
    const { areaName, cityOrDistrict, description, isActive } = req.body;
    if (
      typeof areaName !== "string" || !areaName.trim() ||
      typeof cityOrDistrict !== "string" || !cityOrDistrict.trim() ||
      typeof description !== "string" || !description.trim()
    ) {
      return res.status(400).json({ success: false, message: "Please provide valid collection area information." });
    }
    const area = await CollectionArea.create({
      areaName: areaName.trim(),
      cityOrDistrict: cityOrDistrict.trim(),
      description: description.trim(),
      isActive: typeof isActive === "boolean" ? isActive : true,
    });
    return res.status(201).json({ success: true, message: "Collection area created successfully.", data: area });
  } catch (error) {
    console.error("Create area error:", error);
    return res.status(500).json({ success: false, message: "Failed to create collection area." });
  }
});

// Update collection area
router.put("/areas/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid collection area ID." });
    const { areaName, cityOrDistrict, description, isActive } = req.body;
    const updates = {};
    if (areaName !== undefined) {
      if (typeof areaName !== "string" || !areaName.trim()) return res.status(400).json({ success: false, message: "Area name is invalid." });
      updates.areaName = areaName.trim();
    }
    if (cityOrDistrict !== undefined) {
      if (typeof cityOrDistrict !== "string" || !cityOrDistrict.trim()) return res.status(400).json({ success: false, message: "City or district is invalid." });
      updates.cityOrDistrict = cityOrDistrict.trim();
    }
    if (description !== undefined) {
      if (typeof description !== "string" || !description.trim()) return res.status(400).json({ success: false, message: "Area description is invalid." });
      updates.description = description.trim();
    }
    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") return res.status(400).json({ success: false, message: "Active status must be true or false." });
      updates.isActive = isActive;
    }
    const area = await CollectionArea.findByIdAndUpdate(id, { $set: updates }, { new: true, runValidators: true });
    if (!area) return res.status(404).json({ success: false, message: "Collection area not found." });
    return res.status(200).json({ success: true, message: "Collection area updated successfully.", data: area });
  } catch (error) {
    console.error("Update area error:", error);
    return res.status(500).json({ success: false, message: "Failed to update collection area." });
  }
});

// Delete unused areas; deactivate areas already referenced by requests.
router.delete("/areas/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid collection area ID." });
    const area = await CollectionArea.findById(id);
    if (!area) return res.status(404).json({ success: false, message: "Collection area not found." });
    const isUsed = await CollectionRequest.exists({ area: area._id });
    if (isUsed) {
      area.isActive = false;
      await area.save();
      return res.status(200).json({ success: true, message: "Area is already used and has been deactivated.", data: area });
    }
    await CollectionArea.findByIdAndDelete(id);
    return res.status(200).json({ success: true, message: "Collection area deleted successfully." });
  } catch (error) {
    console.error("Delete area error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete collection area." });
  }
});

export default router;
