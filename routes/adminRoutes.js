import express from "express";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import WasteCategory from "../models/WasteCategory.js";
import CollectionArea from "../models/CollectionArea.js";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";
import RecyclingRecord from "../models/RecyclingRecord.js";
import RecyclingCenter from "../models/RecyclingCenter.js";
import Notification from "../models/Notification.js";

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
      monthlyWasteCollection,
      areaWiseCollection,
      recyclingCenterPerformance,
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
      requests.aggregate([
        { $match: { collectionDate: { $gte: new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1), $ne: null } } },
        { $unwind: "$items" },
        { $match: { "items.actualWeightKg": { $gt: 0 } } },
        { $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$collectionDate" } },
          totalWeight: { $sum: "$items.actualWeightKg" },
          collectionRequests: { $addToSet: "$_id" },
        } },
        { $project: {
          _id: 1,
          total: { $round: ["$totalWeight", 2] },
          requestCount: { $size: "$collectionRequests" },
        } },
        { $sort: { _id: 1 } },
      ]).toArray(),
      requests.aggregate([
        { $match: { collectionDate: { $ne: null }, items: { $exists: true, $ne: [] } } },
        { $unwind: "$items" },
        { $match: { "items.actualWeightKg": { $gt: 0 } } },
        { $group: {
          _id: { $ifNull: ["$areaName", "Unknown Area"] },
          totalWeight: { $sum: "$items.actualWeightKg" },
          collectionRequests: { $addToSet: "$_id" },
        } },
        { $project: {
          _id: 1,
          totalWeight: { $round: ["$totalWeight", 2] },
          requestCount: { $size: "$collectionRequests" },
        } },
        { $sort: { totalWeight: -1, _id: 1 } },
      ]).toArray(),
      recyclingRecords.aggregate([
        { $group: {
          _id: {
            $cond: [
              { $eq: [{ $ifNull: ["$recyclingCenter", ""] }, ""] },
              "Center not selected",
              "$recyclingCenter",
            ],
          },
          totalActualWeight: { $sum: "$actualWeightKg" },
          totalRecyclableWeight: { $sum: "$recyclableWeightKg" },
          totalNonRecyclableWeight: { $sum: "$nonRecyclableWeightKg" },
          totalRecords: { $sum: 1 },
          processedRecords: { $sum: { $cond: [{ $eq: ["$processingStatus", "PROCESSED"] }, 1, 0] } },
        } },
        { $project: {
          _id: 1,
          totalActualWeight: { $round: ["$totalActualWeight", 2] },
          totalRecyclableWeight: { $round: ["$totalRecyclableWeight", 2] },
          totalNonRecyclableWeight: { $round: ["$totalNonRecyclableWeight", 2] },
          totalRecords: 1,
          processedRecords: 1,
        } },
        { $sort: { totalRecyclableWeight: -1, _id: 1 } },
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
        { $match: { status: { $in: ["COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED"] } } },
        { $unwind: "$items" },
        { $match: { "items.actualWeightKg": { $gt: 0 } } },
        { $group: {
          _id: "$items.categoryName",
          weight: { $sum: "$items.actualWeightKg" },
          count: { $sum: 1 },
        } },
        { $project: {
          _id: 1,
          weight: { $round: ["$weight", 2] },
          count: 1,
        } },
        { $sort: { weight: -1, _id: 1 } },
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
          monthlyWasteCollection,
          areaWiseCollection,
          recyclingCenterPerformance,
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

const normalizeAcceptedWasteExamples = (value) => {
  if (value === undefined) return { valid: true, values: undefined };
  if (!Array.isArray(value) || value.length > 20) return { valid: false };

  const values = [];
  for (const example of value) {
    if (typeof example !== "string" || !example.trim() || example.trim().length > 60) {
      return { valid: false };
    }
    const normalized = example.trim();
    const alreadyAdded = values.some(
      (existing) => existing.toLowerCase() === normalized.toLowerCase()
    );
    if (!alreadyAdded) values.push(normalized);
  }

  return { valid: true, values };
};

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
    const { name, description, image, pricePerKg, isActive, acceptedWasteExamples } = req.body;
    const acceptedExamples = normalizeAcceptedWasteExamples(acceptedWasteExamples);
    if (!acceptedExamples.valid) {
      return res.status(400).json({ success: false, message: "Provide up to 20 valid accepted waste examples (maximum 60 characters each)." });
    }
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
      acceptedWasteExamples: acceptedExamples.values ?? [],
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
    const { name, description, image, pricePerKg, isActive, acceptedWasteExamples } = req.body;
    const updates = {};
    if (acceptedWasteExamples !== undefined) {
      const acceptedExamples = normalizeAcceptedWasteExamples(acceptedWasteExamples);
      if (!acceptedExamples.valid) {
        return res.status(400).json({ success: false, message: "Provide up to 20 valid accepted waste examples (maximum 60 characters each)." });
      }
      updates.acceptedWasteExamples = acceptedExamples.values;
    }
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
    const existingArea = await CollectionArea.findOne({
      areaName: { $regex: `^${areaName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      cityOrDistrict: { $regex: `^${cityOrDistrict.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
    }).lean();

    if (existingArea) {
      return res.status(409).json({ success: false, message: "A collection area with this name and city already exists." });
    }

    const area = await CollectionArea.create({
      areaName: areaName.trim(),
      cityOrDistrict: cityOrDistrict.trim(),
      description: description.trim(),
      isActive: typeof isActive === "boolean" ? isActive : true,
    });
    return res.status(201).json({ success: true, message: "Collection area created successfully.", data: area });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "A collection area with this name and city already exists." });
    }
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
    if (updates.areaName || updates.cityOrDistrict) {
      const currentArea = await CollectionArea.findById(id).lean();
      if (!currentArea) return res.status(404).json({ success: false, message: "Collection area not found." });
      const nextName = updates.areaName || currentArea.areaName;
      const nextCity = updates.cityOrDistrict || currentArea.cityOrDistrict;
      const duplicate = await CollectionArea.findOne({
        _id: { $ne: currentArea._id },
        areaName: { $regex: `^${nextName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
        cityOrDistrict: { $regex: `^${nextCity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      }).lean();
      if (duplicate) {
        return res.status(409).json({ success: false, message: "A collection area with this name and city already exists." });
      }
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


// ----------------------------------
// COLLECTION REQUEST MANAGEMENT
// ----------------------------------

const notifyUser = async ({ recipient, recipientRole, title, message, relatedRequest }) => {
  try {
    await Notification.create({
      recipient: String(recipient),
      recipientRole,
      title,
      message,
      type: "REQUEST",
      relatedRequest,
    });
  } catch (error) {
    console.error("Admin action notification creation failed:", error);
  }
};

const getUserById = async (id) => {
  const users = mongoose.connection.collection("user");
  const queryId = mongoose.isValidObjectId(String(id)) ? new mongoose.Types.ObjectId(String(id)) : String(id);
  return (await users.findOne({ _id: queryId })) || (await users.findOne({ _id: String(id) }));
};

// List requests with search, filters and pagination.
router.get("/requests", async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const { status, paymentStatus, search } = req.query;
    const sortBy = typeof req.query.sortBy === "string" ? req.query.sortBy : "createdAt";
    const sortOrder = req.query.sortOrder === "asc" ? 1 : -1;
    const allowedStatuses = ["ALL", "REQUESTED", "APPROVED", "REJECTED", "SCHEDULED", "COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED", "CANCELLED"];
    const allowedPaymentStatuses = ["ALL", "UNPAID", "PENDING", "PAID", "FAILED"];
    const allowedSortFields = ["createdAt", "preferredPickupDate", "requestNumber", "estimatedFee", "status", "paymentStatus"];

    if (typeof status === "string" && !allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid request status filter." });
    }
    if (typeof paymentStatus === "string" && !allowedPaymentStatuses.includes(paymentStatus)) {
      return res.status(400).json({ success: false, message: "Invalid payment status filter." });
    }
    if (!allowedSortFields.includes(sortBy)) {
      return res.status(400).json({ success: false, message: "Invalid request sorting field." });
    }

    const filter = {};
    if (typeof status === "string" && status !== "ALL") filter.status = status;
    if (typeof paymentStatus === "string" && paymentStatus !== "ALL") filter.paymentStatus = paymentStatus;

    if (typeof search === "string" && search.trim()) {
      const escaped = search.trim().slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const searchRegex = new RegExp(escaped, "i");
      const matchingCustomers = await mongoose.connection.collection("user").find(
        { $or: [{ name: searchRegex }, { email: searchRegex }] },
        { projection: { _id: 1 } }
      ).toArray();
      const matchingCustomerIds = matchingCustomers.flatMap((user) => [
        String(user._id),
        ...(mongoose.isValidObjectId(String(user._id)) ? [new mongoose.Types.ObjectId(String(user._id))] : []),
      ]);

      filter.$or = [
        { requestNumber: searchRegex },
        { pickupAddress: searchRegex },
        { areaName: searchRegex },
        ...(matchingCustomerIds.length ? [{ customer: { $in: matchingCustomerIds } }] : []),
      ];
    }

    const sort = { [sortBy]: sortOrder, _id: sortOrder };
    const [total, requests] = await Promise.all([
      CollectionRequest.countDocuments(filter),
      CollectionRequest.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    ]);

    const userIds = [...new Set(requests.flatMap((request) => [String(request.customer), ...(request.assignedOperator ? [String(request.assignedOperator)] : [])]))];
    const userQueries = userIds.map((id) => mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : id);
    const users = await mongoose.connection.collection("user").find({ _id: { $in: userQueries } }, {
      projection: { name: 1, email: 1, phone: 1, role: 1, isActive: 1 },
    }).toArray();
    const userMap = new Map(users.map((user) => [String(user._id), user]));
    const recyclingRecords = await RecyclingRecord.find({
      collectionRequest: { $in: requests.map((request) => request._id) },
    }).lean();
    const recyclingByRequest = new Map();
    for (const record of recyclingRecords) {
      const key = String(record.collectionRequest);
      const existing = recyclingByRequest.get(key) || [];
      existing.push(record);
      recyclingByRequest.set(key, existing);
    }

    return res.status(200).json({
      success: true,
      data: requests.map((request) => ({
        ...request,
        customerDetails: userMap.get(String(request.customer)) || null,
        operatorDetails: request.assignedOperator ? userMap.get(String(request.assignedOperator)) || null : null,
        recycling: recyclingByRequest.get(String(request._id)) || [],
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error("Admin request list error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve collection requests." });
  }
});

// Active operators available for assignment.
router.get("/request-operators", async (req, res) => {
  try {
    const operators = await mongoose.connection.collection("user").find(
      { role: "OPERATOR", isActive: { $ne: false } },
      { projection: { name: 1, email: 1, phone: 1 } }
    ).sort({ name: 1 }).toArray();
    return res.status(200).json({
      success: true,
      data: operators.map((operator) => ({ ...operator, _id: String(operator._id) })),
    });
  } catch (error) {
    console.error("Admin request operators error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve active operators." });
  }
});

// Approve and assign, reject with reason, or reassign before collection starts.
router.patch("/requests/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { action, operatorId, reason } = req.body || {};
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid request ID." });
    const request = await CollectionRequest.findById(id);
    if (!request) return res.status(404).json({ success: false, message: "Collection request not found." });

    if (action === "approve" || action === "reassign") {
      if (!operatorId || !mongoose.isValidObjectId(operatorId)) {
        return res.status(400).json({ success: false, message: "Select a valid operator." });
      }
      if (["COLLECTED", "AWAITING_PAYMENT", "PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(request.status)) {
        return res.status(409).json({ success: false, message: "This request can no longer be assigned or reassigned." });
      }
      if (action === "approve" && request.status !== "REQUESTED") {
        return res.status(409).json({ success: false, message: "Only requested items can be approved." });
      }
      const operator = await getUserById(operatorId);
      if (!operator || operator.role !== "OPERATOR" || operator.isActive === false) {
        return res.status(400).json({ success: false, message: "Selected operator is unavailable or inactive." });
      }

      request.assignedOperator = String(operator._id);
      if (action === "approve") request.status = "APPROVED";
      await request.save();

      await notifyUser({
        recipient: request.customer,
        recipientRole: "CUSTOMER",
        title: action === "approve" ? "Collection request approved" : "Collection operator reassigned",
        message: action === "approve"
          ? `Your request ${request.requestNumber} has been approved and assigned to an operator.`
          : `The operator for request ${request.requestNumber} has been changed.`,
        relatedRequest: request._id,
      });
      await notifyUser({
        recipient: operator._id,
        recipientRole: "OPERATOR",
        title: action === "approve" ? "New collection assigned" : "Collection reassigned to you",
        message: `Request ${request.requestNumber} is assigned to you.`,
        relatedRequest: request._id,
      });

      return res.status(200).json({ success: true, message: action === "approve" ? "Request approved and assigned successfully." : "Operator reassigned successfully.", data: request });
    }

    if (action === "reject") {
      if (!["REQUESTED", "APPROVED", "SCHEDULED"].includes(request.status)) {
        return res.status(409).json({ success: false, message: "This request can no longer be rejected." });
      }
      if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
        return res.status(400).json({ success: false, message: "A rejection reason (up to 500 characters) is required." });
      }
      const previousOperator = request.assignedOperator;
      request.status = "REJECTED";
      request.assignedOperator = null;
      request.collectionNotes = [request.collectionNotes, `Rejected: ${reason.trim()}`].filter(Boolean).join("\\n");
      await request.save();

      await notifyUser({
        recipient: request.customer,
        recipientRole: "CUSTOMER",
        title: "Collection request rejected",
        message: `Request ${request.requestNumber} was rejected. Reason: ${reason.trim()}`,
        relatedRequest: request._id,
      });
      if (previousOperator) {
        await notifyUser({
          recipient: previousOperator,
          recipientRole: "OPERATOR",
          title: "Collection assignment cancelled",
          message: `Request ${request.requestNumber} is no longer assigned to you.`,
          relatedRequest: request._id,
        });
      }
      return res.status(200).json({ success: true, message: "Request rejected successfully.", data: request });
    }

    return res.status(400).json({ success: false, message: "Unsupported request action." });
  } catch (error) {
    console.error("Admin request update error:", error);
    return res.status(500).json({ success: false, message: "Failed to update collection request." });
  }
});


// ----------------------------------
// RECYCLING RECORDS & PAYMENT OVERSIGHT
// ----------------------------------

const buildAdminListOptions = (query) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 10)),
  search: typeof query.search === "string" ? query.search.trim().slice(0, 100) : "",
});

const escapeRegex = (value) => value.split("").map((character) => ".*+?^\${}()|[]\\".includes(character) ? "\\" + character : character).join("");

const getAdminUserDetails = async (ids) => {
  const uniqueIds = [...new Set(ids.filter(Boolean).map(String))];
  if (uniqueIds.length === 0) return new Map();
  const objectIds = uniqueIds.map((id) => mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(id) : id);
  const users = await mongoose.connection.collection("user").find(
    { _id: { $in: objectIds } },
    { projection: { name: 1, email: 1, phone: 1, role: 1 } }
  ).toArray();
  return new Map(users.map((user) => [String(user._id), user]));
};

// Admin can review every saved recycling record without changing the Operator's processing data.
router.get("/recycling-records", async (req, res) => {
  try {
    const { page, limit, search } = buildAdminListOptions(req.query);
    const status = typeof req.query.status === "string" ? req.query.status : "ALL";
    const sortBy = typeof req.query.sortBy === "string" ? req.query.sortBy : "updatedAt";
    const sortOrder = req.query.sortOrder === "asc" ? 1 : req.query.sortOrder === "desc" ? -1 : null;
    const sortFields = { updatedAt: "updatedAt", categoryName: "categoryName", actualWeightKg: "actualWeightKg", status: "processingStatus" };
    if (!["ALL", "PENDING", "PROCESSED"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid recycling processing status." });
    }
    if (!sortFields[sortBy] || sortOrder === null) {
      return res.status(400).json({ success: false, message: "Invalid recycling sort option." });
    }

    const filter = {};
    if (status !== "ALL") filter.processingStatus = status;
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      const matchingRequests = await CollectionRequest.find({ requestNumber: regex }).distinct("_id");
      filter.$or = [
        { categoryName: regex },
        { recyclingCenter: regex },
        { notes: regex },
        ...(matchingRequests.length ? [{ collectionRequest: { $in: matchingRequests } }] : []),
      ];
    }

    const [total, records, totals] = await Promise.all([
      RecyclingRecord.countDocuments(filter),
      RecyclingRecord.find(filter)
        .populate("collectionRequest", "requestNumber customer pickupAddress areaName status paymentStatus")
        .sort({ [sortFields[sortBy]]: sortOrder, createdAt: sortOrder })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      RecyclingRecord.aggregate([
        { $group: {
          _id: null,
          totalRecords: { $sum: 1 },
          pendingRecords: { $sum: { $cond: [{ $eq: ["$processingStatus", "PENDING"] }, 1, 0] } },
          processedRecords: { $sum: { $cond: [{ $eq: ["$processingStatus", "PROCESSED"] }, 1, 0] } },
          actualWeightKg: { $sum: "$actualWeightKg" },
          recyclableWeightKg: { $sum: "$recyclableWeightKg" },
          nonRecyclableWeightKg: { $sum: "$nonRecyclableWeightKg" },
        } },
      ]),
    ]);

    const userMap = await getAdminUserDetails(records.map((record) => record.collectionRequest?.customer));
    return res.status(200).json({
      success: true,
      message: "Recycling records retrieved successfully.",
      data: records.map((record) => ({
        ...record,
        customerDetails: record.collectionRequest
          ? userMap.get(String(record.collectionRequest.customer)) || null
          : null,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      summary: totals[0] || {
        totalRecords: 0, pendingRecords: 0, processedRecords: 0,
        actualWeightKg: 0, recyclableWeightKg: 0, nonRecyclableWeightKg: 0,
      },
    });
  } catch (error) {
    console.error("Admin recycling records error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve recycling records." });
  }
});

// Admin can review payment transactions; payment status is read-only and is never inferred from request status.
router.get("/payments", async (req, res) => {
  try {
    const { page, limit, search } = buildAdminListOptions(req.query);
    const status = typeof req.query.status === "string" ? req.query.status : "ALL";
    const allowedStatuses = ["ALL", "UNPAID", "PENDING", "PAID", "FAILED"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid payment status." });
    }

    const filter = {};
    if (status !== "ALL") filter.status = status;
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      const [matchingRequests, matchingUsers] = await Promise.all([
        CollectionRequest.find({ requestNumber: regex }).distinct("_id"),
        mongoose.connection.collection("user").find(
          { $or: [{ name: regex }, { email: regex }] },
          { projection: { _id: 1 } }
        ).toArray(),
      ]);
      filter.$or = [
        { transactionId: regex },
        { stripeCheckoutSessionId: regex },
        { stripePaymentIntentId: regex },
        ...(matchingRequests.length ? [{ collectionRequest: { $in: matchingRequests } }] : []),
        ...(matchingUsers.length ? [{ customer: { $in: matchingUsers.map((user) => String(user._id)) } }] : []),
      ];
    }

    const [total, payments, totals] = await Promise.all([
      Payment.countDocuments(filter),
      Payment.find(filter)
        .populate("collectionRequest", "requestNumber status paymentStatus pickupAddress areaName")
        .sort({ paidAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Payment.aggregate([
        { $group: {
          _id: null,
          totalTransactions: { $sum: 1 },
          paidTransactions: { $sum: { $cond: [{ $eq: ["$status", "PAID"] }, 1, 0] } },
          pendingTransactions: { $sum: { $cond: [{ $eq: ["$status", "PENDING"] }, 1, 0] } },
          failedTransactions: { $sum: { $cond: [{ $eq: ["$status", "FAILED"] }, 1, 0] } },
          totalPaid: { $sum: { $cond: [{ $eq: ["$status", "PAID"] }, "$amount", 0] } },
        } },
      ]),
    ]);

    const userMap = await getAdminUserDetails(payments.map((payment) => payment.customer));
    return res.status(200).json({
      success: true,
      message: "Payment transactions retrieved successfully.",
      data: payments.map((payment) => ({
        ...payment,
        requestNumber: payment.collectionRequest?.requestNumber || "Request unavailable",
        requestId: payment.collectionRequest?._id || null,
        transactionReference: payment.transactionId || payment.stripePaymentIntentId || payment.stripeCheckoutSessionId || "",
        customerDetails: userMap.get(String(payment.customer)) || null,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      summary: totals[0] || {
        totalTransactions: 0, paidTransactions: 0, pendingTransactions: 0,
        failedTransactions: 0, totalPaid: 0,
      },
    });
  } catch (error) {
    console.error("Admin payments error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve payment transactions." });
  }
});

// ----------------------------------
// RECYCLING CENTER MANAGEMENT
// ----------------------------------

router.get("/recycling-centers", async (req, res) => {
  try {
    const centers = await RecyclingCenter.find().sort({ centerName: 1 }).lean();
    return res.status(200).json({ success: true, message: "Recycling centers retrieved successfully.", data: centers });
  } catch (error) {
    console.error("Get recycling centers error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve recycling centers." });
  }
});

router.post("/recycling-centers", async (req, res) => {
  try {
    const { centerName, address = "", cityOrDistrict, description = "", contactPhone = "", isActive = true } = req.body || {};
    if (typeof centerName !== "string" || !centerName.trim() ||
        typeof cityOrDistrict !== "string" || !cityOrDistrict.trim() ||
        typeof address !== "string" || address.length > 300 ||
        typeof description !== "string" || description.length > 500 ||
        typeof contactPhone !== "string" || contactPhone.length > 30 ||
        typeof isActive !== "boolean") {
      return res.status(400).json({ success: false, message: "Please provide valid recycling center information." });
    }
    const center = await RecyclingCenter.create({
      centerName: centerName.trim(),
      address: address.trim(),
      cityOrDistrict: cityOrDistrict.trim(),
      description: description.trim(),
      contactPhone: contactPhone.trim(),
      isActive,
    });
    return res.status(201).json({ success: true, message: "Recycling center created successfully.", data: center });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A recycling center with this name already exists." });
    console.error("Create recycling center error:", error);
    return res.status(500).json({ success: false, message: "Failed to create recycling center." });
  }
});

router.put("/recycling-centers/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid recycling center ID." });
    const allowed = ["centerName", "address", "cityOrDistrict", "description", "contactPhone", "isActive"];
    const updates = {};
    for (const key of allowed) {
      if (req.body?.[key] === undefined) continue;
      const value = req.body[key];
      if (key === "isActive") {
        if (typeof value !== "boolean") return res.status(400).json({ success: false, message: "Active status must be true or false." });
        updates[key] = value;
      } else {
        const limits = { centerName: 120, address: 300, cityOrDistrict: 100, description: 500, contactPhone: 30 };
        if (typeof value !== "string" || (key === "centerName" || key === "cityOrDistrict" ? !value.trim() : false) || value.length > limits[key]) {
          return res.status(400).json({ success: false, message: "Invalid " + key + "." });
        }
        updates[key] = value.trim();
      }
    }
    const center = await RecyclingCenter.findByIdAndUpdate(id, { $set: updates }, { new: true, runValidators: true });
    if (!center) return res.status(404).json({ success: false, message: "Recycling center not found." });
    return res.status(200).json({ success: true, message: "Recycling center updated successfully.", data: center });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: "A recycling center with this name already exists." });
    console.error("Update recycling center error:", error);
    return res.status(500).json({ success: false, message: "Failed to update recycling center." });
  }
});

router.delete("/recycling-centers/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid recycling center ID." });
    const center = await RecyclingCenter.findById(id);
    if (!center) return res.status(404).json({ success: false, message: "Recycling center not found." });
    const isUsed = await RecyclingRecord.exists({ recyclingCenter: center.centerName });
    if (isUsed) {
      center.isActive = false;
      await center.save();
      return res.status(200).json({ success: true, message: "This center is already used in recycling records, so it has been deactivated.", data: center });
    }
    await RecyclingCenter.findByIdAndDelete(id);
    return res.status(200).json({ success: true, message: "Recycling center deleted successfully." });
  } catch (error) {
    console.error("Delete recycling center error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete recycling center." });
  }
});

export default router;
