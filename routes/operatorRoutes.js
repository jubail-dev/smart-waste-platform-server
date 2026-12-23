import express from "express";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import CollectionRequest from "../models/CollectionRequest.js";
import RecyclingRecord from "../models/RecyclingRecord.js";
import RecyclingCenter from "../models/RecyclingCenter.js";
import Notification from "../models/Notification.js";

const router = express.Router();
router.use(verifyToken, verifyRole("OPERATOR"));

const assignedFilter = (operatorId) => ({ assignedOperator: String(operatorId) });

const createNotificationSafely = async (notification) => {
  try {
    await Notification.create(notification);
  } catch (error) {
    console.error("Operator action notification creation failed:", error);
  }
};

const getCustomerDetails = async (customerId) => {
  const users = mongoose.connection.collection("user");
  const objectId = mongoose.isValidObjectId(String(customerId))
    ? new mongoose.Types.ObjectId(String(customerId))
    : null;
  return (objectId && await users.findOne({ _id: objectId }, {
    projection: { name: 1, email: 1, phone: 1 },
  })) || await users.findOne({ _id: String(customerId) }, {
    projection: { name: 1, email: 1, phone: 1 },
  });
};

router.get("/dashboard", async (req, res) => {
  try {
    const filter = assignedFilter(req.user.id);
    const [totalAssigned, newAssigned, scheduledPickups, collectedRequests, completedRequests, weightSummary, categoryDistribution, statusDistribution] = await Promise.all([
      CollectionRequest.countDocuments(filter),
      CollectionRequest.countDocuments({ ...filter, status: "APPROVED" }),
      CollectionRequest.countDocuments({ ...filter, status: "SCHEDULED" }),
      CollectionRequest.countDocuments({ ...filter, status: { $in: ["COLLECTED", "AWAITING_PAYMENT", "PAID"] } }),
      CollectionRequest.countDocuments({ ...filter, status: "COMPLETED" }),
      CollectionRequest.aggregate([
        { $match: filter }, { $unwind: "$items" },
        { $group: { _id: null, total: { $sum: { $ifNull: ["$items.actualWeightKg", 0] } } } },
      ]),
      CollectionRequest.aggregate([
        { $match: filter }, { $unwind: "$items" },
        { $group: { _id: "$items.categoryName", weight: { $sum: { $ifNull: ["$items.actualWeightKg", "$items.estimatedWeightKg"] } }, count: { $sum: 1 } } },
        { $sort: { weight: -1 } },
      ]),
      CollectionRequest.aggregate([
        { $match: filter }, { $group: { _id: "$status", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
      ]),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        statistics: {
          totalAssigned,
          newAssigned,
          scheduledPickups,
          collectedRequests,
          completedRequests,
          totalWasteCollected: weightSummary[0]?.total || 0,
        },
        charts: { categoryDistribution, statusDistribution },
      },
    });
  } catch (error) {
    console.error("Operator dashboard error:", error);
    return res.status(500).json({ success: false, message: "Failed to load operator dashboard." });
  }
});

router.get("/requests", async (req, res) => {
  try {
    const requestedPage = Number.parseInt(req.query.page, 10) || 1;
    const requestedLimit = Number.parseInt(req.query.limit, 10) || 10;
    const page = Math.max(1, requestedPage);
    const limit = Math.min(50, Math.max(1, requestedLimit));
    const filter = assignedFilter(req.user.id);

    const allowedStatuses = [
      "APPROVED",
      "SCHEDULED",
      "COLLECTED",
      "AWAITING_PAYMENT",
      "PAID",
      "COMPLETED",
    ];

    if (typeof req.query.status === "string" && req.query.status !== "ALL") {
      if (!allowedStatuses.includes(req.query.status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid request status filter.",
        });
      }
      filter.status = req.query.status;
    }

    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\\]\\]/g, "\\$&");
      filter.$or = [
        { requestNumber: { $regex: escaped, $options: "i" } },
        { pickupAddress: { $regex: escaped, $options: "i" } },
        { areaName: { $regex: escaped, $options: "i" } },
      ];
    }

    const sortableFields = {
      preferredPickupDate: "preferredPickupDate",
      createdAt: "createdAt",
      requestNumber: "requestNumber",
      status: "status",
    };
    const sortField =
      typeof req.query.sortBy === "string" && sortableFields[req.query.sortBy]
        ? sortableFields[req.query.sortBy]
        : "preferredPickupDate";
    const sortDirection = req.query.sortOrder === "desc" ? -1 : 1;

    const [total, requests] = await Promise.all([
      CollectionRequest.countDocuments(filter),
      CollectionRequest.find(filter)
        .sort({ [sortField]: sortDirection, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const customerIds = [...new Set(requests.map((item) => String(item.customer)))];
    const objectIds = customerIds
      .filter(mongoose.isValidObjectId)
      .map((id) => new mongoose.Types.ObjectId(id));
    const users = await mongoose.connection.collection("user").find(
      {
        $or: [{ _id: { $in: objectIds } }, { _id: { $in: customerIds } }],
      },
      { projection: { name: 1, email: 1, phone: 1 } }
    ).toArray();
    const userMap = new Map(users.map((user) => [String(user._id), user]));

    return res.status(200).json({
      success: true,
      data: requests.map((request) => ({
        ...request,
        customerDetails: userMap.get(String(request.customer)) || null,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Operator request list error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load assigned requests.",
    });
  }
});

router.get("/requests/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid request ID." });
    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      ...assignedFilter(req.user.id),
    }).lean();
    if (!request) return res.status(404).json({ success: false, message: "Assigned request not found." });
    const [customer, recycling] = await Promise.all([
      getCustomerDetails(request.customer),
      RecyclingRecord.find({ collectionRequest: request._id }).sort({ createdAt: 1 }).lean(),
    ]);
    return res.status(200).json({
      success: true,
      data: { ...request, customerDetails: customer || null, recycling },
    });
  } catch (error) {
    console.error("Operator request details error:", error);
    return res.status(500).json({ success: false, message: "Failed to load request details." });
  }
});


// Confirm or update the pickup schedule for an assigned request.
router.patch("/requests/:id/schedule", async (req, res) => {
  try {
    const { scheduledPickupDate, scheduledTimeSlot } = req.body || {};
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid request ID." });
    }
    if (typeof scheduledPickupDate !== "string" || !scheduledPickupDate.trim() || typeof scheduledTimeSlot !== "string" || !scheduledTimeSlot.trim()) {
      return res.status(400).json({ success: false, message: "Pickup date and time slot are required." });
    }
    const date = new Date(scheduledPickupDate);
    if (Number.isNaN(date.getTime())) {
      return res.status(400).json({ success: false, message: "Please provide a valid pickup date." });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (date < today) {
      return res.status(400).json({ success: false, message: "Pickup date cannot be in the past." });
    }
    const timeSlot = scheduledTimeSlot.trim();
    if (timeSlot.length > 80) {
      return res.status(400).json({ success: false, message: "Pickup time slot is too long." });
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      ...assignedFilter(req.user.id),
    });
    if (!request) {
      return res.status(404).json({ success: false, message: "Assigned request not found." });
    }
    if (!["APPROVED", "SCHEDULED"].includes(request.status)) {
      return res.status(409).json({ success: false, message: "Only approved requests can be scheduled or rescheduled." });
    }

    request.scheduledPickupDate = date;
    request.scheduledTimeSlot = timeSlot;
    request.status = "SCHEDULED";
    await request.save();

    await createNotificationSafely({
      recipient: String(request.customer),
      recipientRole: "CUSTOMER",
      title: "Pickup schedule confirmed",
      message: `Your waste collection request ${request.requestNumber} is scheduled for ${date.toLocaleDateString()} (${timeSlot}).`,
      type: "COLLECTION",
      relatedRequest: request._id,
    });

    return res.status(200).json({
      success: true,
      message: "Pickup schedule saved successfully.",
      data: {
        scheduledPickupDate: request.scheduledPickupDate,
        scheduledTimeSlot: request.scheduledTimeSlot,
        status: request.status,
      },
    });
  } catch (error) {
    console.error("Operator pickup scheduling error:", error);
    return res.status(500).json({ success: false, message: "Failed to save pickup schedule." });
  }
});


// Record actual waste weights after collecting an assigned request.
router.patch("/requests/:id/collection", async (req, res) => {
  try {
    const { items, collectionProofImage = "", collectionNotes = "" } = req.body || {};
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid request ID." });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "Actual weight is required for every waste category." });
    }
    if (typeof collectionProofImage !== "string" || collectionProofImage.length > 2000) {
      return res.status(400).json({ success: false, message: "Collection proof must be a valid image URL." });
    }
    if (typeof collectionNotes !== "string" || collectionNotes.trim().length > 1000) {
      return res.status(400).json({ success: false, message: "Collection notes cannot exceed 1000 characters." });
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      ...assignedFilter(req.user.id),
    });
    if (!request) {
      return res.status(404).json({ success: false, message: "Assigned request not found." });
    }
    if (request.status !== "SCHEDULED") {
      return res.status(409).json({ success: false, message: "Only scheduled requests can be marked as collected." });
    }
    if (items.length !== request.items.length) {
      return res.status(400).json({ success: false, message: "Submit an actual weight for every selected waste category." });
    }

    const submittedById = new Map();
    for (const entry of items) {
      if (!entry || typeof entry.itemId !== "string" || submittedById.has(entry.itemId)) {
        return res.status(400).json({ success: false, message: "Invalid or duplicate waste item." });
      }
      const weight = Number(entry.actualWeightKg);
      if (!Number.isFinite(weight) || weight < 0 || weight > 100000) {
        return res.status(400).json({ success: false, message: "Actual weight must be a valid number between 0 and 100000 kg." });
      }
      submittedById.set(entry.itemId, weight);
    }

    for (const item of request.items) {
      const actualWeight = submittedById.get(String(item._id));
      if (actualWeight === undefined) {
        return res.status(400).json({ success: false, message: "Actual weight is missing for one or more waste categories." });
      }
      item.actualWeightKg = actualWeight;
    }

    request.collectionProofImage = collectionProofImage.trim();
    request.collectionNotes = collectionNotes.trim();
    request.collectionDate = new Date();
    request.status = "COLLECTED";
    request.finalFee = null;
    await request.save();

    await createNotificationSafely({
      recipient: String(request.customer),
      recipientRole: "CUSTOMER",
      title: "Waste collection completed",
      message: "The waste for request " + request.requestNumber + " has been collected. Your final fee will be calculated shortly.",
      type: "COLLECTION",
      relatedRequest: request._id,
    });

    return res.status(200).json({
      success: true,
      message: "Collection details saved successfully.",
      data: {
        status: request.status,
        collectionDate: request.collectionDate,
        collectionProofImage: request.collectionProofImage,
        collectionNotes: request.collectionNotes,
        items: request.items,
      },
    });
  } catch (error) {
    console.error("Operator collection recording error:", error);
    return res.status(500).json({ success: false, message: "Failed to save collection details." });
  }
});

// Calculate the final fee only from saved actual weights and price snapshots.
router.patch("/requests/:id/finalize-fee", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid request ID." });
    }
    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      ...assignedFilter(req.user.id),
    });
    if (!request) {
      return res.status(404).json({ success: false, message: "Assigned request not found." });
    }
    if (request.status !== "COLLECTED") {
      return res.status(409).json({ success: false, message: "Record the collection before calculating the final fee." });
    }
    if (request.items.some((item) => item.actualWeightKg == null)) {
      return res.status(409).json({ success: false, message: "Actual weight is missing for one or more categories." });
    }

    const finalFee = request.items.reduce(
      (total, item) => total + (item.actualWeightKg * item.pricePerKg),
      0
    );
    request.finalFee = Number(finalFee.toFixed(2));
    request.status = "AWAITING_PAYMENT";
    await request.save();

    await createNotificationSafely({
      recipient: String(request.customer),
      recipientRole: "CUSTOMER",
      title: "Final collection fee ready",
      message: "The final fee for request " + request.requestNumber + " is ৳" + request.finalFee.toFixed(2) + ". You can now proceed with payment.",
      type: "PAYMENT",
      relatedRequest: request._id,
    });

    return res.status(200).json({
      success: true,
      message: "Final fee calculated successfully.",
      data: { finalFee: request.finalFee, status: request.status },
    });
  } catch (error) {
    console.error("Operator final fee calculation error:", error);
    return res.status(500).json({ success: false, message: "Failed to calculate final fee." });
  }
});

 

// List active recycling centers for the operator's recycling form.
router.get("/recycling-centers", async (req, res) => {
  try {
    const centers = await RecyclingCenter.find({ isActive: true })
      .select("centerName cityOrDistrict address")
      .sort({ centerName: 1 })
      .lean();
    return res.status(200).json({ success: true, data: centers });
  } catch (error) {
    console.error("Operator recycling centers error:", error);
    return res.status(500).json({ success: false, message: "Failed to load active recycling centers." });
  }
});

// List paid collection requests assigned to the current operator for recycling.
router.get("/recycling/requests", async (req, res) => {
  try {
    const requests = await CollectionRequest.find({
      ...assignedFilter(req.user.id),
      status: { $in: ["PAID", "COMPLETED"] },
    }).sort({ collectionDate: -1, updatedAt: -1 }).lean();

    const requestIds = requests.map((request) => request._id);
    const records = await RecyclingRecord.find({
      collectionRequest: { $in: requestIds },
    }).lean();
    const recordsByRequest = new Map();
    for (const record of records) {
      const key = String(record.collectionRequest);
      const existing = recordsByRequest.get(key) || [];
      existing.push(record);
      recordsByRequest.set(key, existing);
    }

    return res.status(200).json({
      success: true,
      data: requests.map((request) => ({
        ...request,
        recycling: recordsByRequest.get(String(request._id)) || [],
      })),
    });
  } catch (error) {
    console.error("Operator recycling request list error:", error);
    return res.status(500).json({ success: false, message: "Failed to load paid collection requests." });
  }
});

// Record recyclable and non-recyclable quantities for every waste category.
router.patch("/requests/:id/recycling", async (req, res) => {
  try {
    const { items } = req.body || {};
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid request ID." });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "Recycling details are required for every waste category." });
    }

    const request = await CollectionRequest.findOne({
      _id: req.params.id,
      ...assignedFilter(req.user.id),
    });
    if (!request) {
      return res.status(404).json({ success: false, message: "Assigned request not found." });
    }
    if (request.status === "COMPLETED") {
      return res.status(409).json({
        success: false,
        message: "This collection is already completed. Its recycling records are read-only and cannot be modified.",
      });
    }
    if (request.status !== "PAID") {
      return res.status(409).json({ success: false, message: "Recycling can only be recorded after payment is confirmed." });
    }
    if (items.length !== request.items.length) {
      return res.status(400).json({ success: false, message: "Submit recycling details for every collected category." });
    }

    const submitted = new Map();
    for (const entry of items) {
      if (!entry || typeof entry.itemId !== "string" || submitted.has(entry.itemId)) {
        return res.status(400).json({ success: false, message: "Invalid or duplicate waste category." });
      }
      const recyclable = Number(entry.recyclableWeightKg);
      const nonRecyclable = Number(entry.nonRecyclableWeightKg);
      if (!Number.isFinite(recyclable) || !Number.isFinite(nonRecyclable) || recyclable < 0 || nonRecyclable < 0) {
        return res.status(400).json({ success: false, message: "Recycling weights must be valid non-negative numbers." });
      }
      const recyclingCenter = entry.recyclingCenter === undefined || entry.recyclingCenter === null
        ? ""
        : entry.recyclingCenter;
      const notes = entry.notes === undefined || entry.notes === null ? "" : entry.notes;
      if (typeof recyclingCenter !== "string" || recyclingCenter.length > 200 ||
          typeof notes !== "string" || notes.length > 1000) {
        return res.status(400).json({
          success: false,
          message: "Select an active recycling center (if available) and provide valid notes.",
        });
      }
      if (!["PENDING", "PROCESSED"].includes(entry.processingStatus)) {
        return res.status(400).json({ success: false, message: "Processing status must be PENDING or PROCESSED." });
      }
      submitted.set(entry.itemId, {
        recyclable,
        nonRecyclable,
        recyclingCenter: recyclingCenter.trim(),
        notes: notes.trim(),
        processingStatus: entry.processingStatus,
      });
    }

    const selectedCenterNames = [...submitted.values()]
      .map((value) => value.recyclingCenter)
      .filter(Boolean)
      .filter((centerName, index, values) => values.indexOf(centerName) === index);
    const activeCenters = selectedCenterNames.length
      ? await RecyclingCenter.find({
          centerName: { $in: selectedCenterNames },
          isActive: true,
        }).select("centerName").lean()
      : [];
    if (selectedCenterNames.some((centerName) => !activeCenters.some((center) => center.centerName === centerName))) {
      return res.status(400).json({
        success: false,
        message: "One or more selected recycling centers are unavailable. Choose an active center.",
      });
    }

    const operations = [];
    for (const wasteItem of request.items) {
      const values = submitted.get(String(wasteItem._id));
      if (!values) {
        return res.status(400).json({ success: false, message: "Recycling details are missing for one or more categories." });
      }
      const actual = Number(wasteItem.actualWeightKg);
      const total = Number((values.recyclable + values.nonRecyclable).toFixed(2));
      if (Math.abs(total - actual) > 0.01) {
        return res.status(400).json({
          success: false,
          message: "Recyclable and non-recyclable weights must add up to the actual collected weight for " + wasteItem.categoryName + ".",
        });
      }
      operations.push({
        updateOne: {
          filter: { collectionRequest: request._id, wasteCategory: wasteItem.category },
          update: {
            $set: {
              categoryName: wasteItem.categoryName,
              actualWeightKg: actual,
              recyclableWeightKg: values.recyclable,
              nonRecyclableWeightKg: values.nonRecyclable,
              recyclingCenter: values.recyclingCenter,
              notes: values.notes,
              processingStatus: values.processingStatus,
              processedAt: values.processingStatus === "PROCESSED" ? new Date() : null,
            },
          },
          upsert: true,
        },
      });
    }

    await RecyclingRecord.bulkWrite(operations);
    const savedRecords = await RecyclingRecord.find({ collectionRequest: request._id }).sort({ createdAt: 1 }).lean();
    const allProcessed = request.items.every((wasteItem) => {
      const record = savedRecords.find((entry) => String(entry.wasteCategory) === String(wasteItem.category));
      return record?.processingStatus === "PROCESSED";
    });

    if (allProcessed && request.status !== "COMPLETED") {
      request.status = "COMPLETED";
      await request.save();
      await createNotificationSafely({
        recipient: String(request.customer),
        recipientRole: "CUSTOMER",
        title: "Waste recycling completed",
        message: "All waste categories for request " + request.requestNumber + " have been processed. Your collection is now completed.",
        type: "COLLECTION",
        relatedRequest: request._id,
      });
    }

    return res.status(200).json({
      success: true,
      message: allProcessed ? "All recycling records saved. Collection marked as completed." : "Recycling records saved. Some categories are still pending.",
      data: { status: request.status, recycling: savedRecords },
    });
  } catch (error) {
    console.error("Operator recycling record error:", error);
    return res.status(500).json({ success: false, message: "Failed to save recycling details." });
  }
});

export default router;
