import express from "express";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import CollectionRequest from "../models/CollectionRequest.js";
import RecyclingRecord from "../models/RecyclingRecord.js";

const router = express.Router();
router.use(verifyToken, verifyRole("OPERATOR"));

const assignedFilter = (operatorId) => ({ assignedOperator: String(operatorId) });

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
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const filter = assignedFilter(req.user.id);
    if (typeof req.query.status === "string" && req.query.status !== "ALL") filter.status = req.query.status;
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\\]\\]/g, "\\$&");
      filter.$or = [
        { requestNumber: { $regex: escaped, $options: "i" } },
        { pickupAddress: { $regex: escaped, $options: "i" } },
        { areaName: { $regex: escaped, $options: "i" } },
      ];
    }
    const [total, requests] = await Promise.all([
      CollectionRequest.countDocuments(filter),
      CollectionRequest.find(filter).sort({ preferredPickupDate: 1, createdAt: -1 })
        .skip((page - 1) * limit).limit(limit).lean(),
    ]);
    const customerIds = [...new Set(requests.map((item) => String(item.customer)))];
    const objectIds = customerIds.filter(mongoose.isValidObjectId).map((id) => new mongoose.Types.ObjectId(id));
    const users = await mongoose.connection.collection("user").find({
      $or: [{ _id: { $in: objectIds } }, { _id: { $in: customerIds } }],
    }, { projection: { name: 1, email: 1, phone: 1 } }).toArray();
    const userMap = new Map(users.map((user) => [String(user._id), user]));

    return res.status(200).json({
      success: true,
      data: requests.map((request) => ({
        ...request,
        customerDetails: userMap.get(String(request.customer)) || null,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error("Operator request list error:", error);
    return res.status(500).json({ success: false, message: "Failed to load assigned requests." });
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

export default router;
