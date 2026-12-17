
import express from "express";
import { randomBytes } from "crypto";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";
import WasteCategory from "../models/WasteCategory.js";
import CollectionArea from "../models/CollectionArea.js";

const router = express.Router();

const REQUEST_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "SCHEDULED",
  "COLLECTED",
  "AWAITING_PAYMENT",
  "PAID",
  "COMPLETED",
  "CANCELLED",
];

// Customer Dashboard Overview
router.get("/dashboard", verifyToken, async (req, res) => {
  try {
    const customerId = req.user.id;

    if (!customerId) {
      return res.status(401).json({
        success: false,
        message: "Invalid customer authentication.",
      });
    }

    const customerFilter = { customer: customerId };

    const [
      totalRequests,
      pendingRequests,
      scheduledPickups,
      completedCollections,
      wasteSummary,
      paymentSummary,
      statusCounts,
      recentRequests,
    ] = await Promise.all([
      CollectionRequest.countDocuments(customerFilter),

      CollectionRequest.countDocuments({
        ...customerFilter,
        status: { $in: ["REQUESTED", "APPROVED"] },
      }),

      CollectionRequest.countDocuments({
        ...customerFilter,
        status: "SCHEDULED",
      }),

      CollectionRequest.countDocuments({
        ...customerFilter,
        status: "COMPLETED",
      }),

      CollectionRequest.aggregate([
        { $match: customerFilter },
        { $unwind: "$items" },
        {
          $group: {
            _id: null,
            totalWasteCollected: {
              $sum: { $ifNull: ["$items.actualWeightKg", 0] },
            },
          },
        },
      ]),

      Payment.aggregate([
        {
          $match: {
            customer: customerId,
            status: "PAID",
          },
        },
        {
          $group: {
            _id: null,
            totalAmountPaid: { $sum: "$amount" },
          },
        },
      ]),

      CollectionRequest.aggregate([
        { $match: customerFilter },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),

      CollectionRequest.find(customerFilter)
        .sort({ createdAt: -1 })
        .limit(5)
        .select(
          "requestNumber items areaName pickupAddress preferredPickupDate preferredTimeSlot estimatedFee finalFee status paymentStatus createdAt"
        )
        .lean(),
    ]);

    const statusOverview = Object.fromEntries(
      REQUEST_STATUSES.map((status) => [status, 0])
    );

    statusCounts.forEach(({ _id, count }) => {
      if (Object.prototype.hasOwnProperty.call(statusOverview, _id)) {
        statusOverview[_id] = count;
      }
    });

    return res.status(200).json({
      success: true,
      message: "Customer dashboard data retrieved successfully.",
      data: {
        statistics: {
          totalRequests,
          pendingRequests,
          scheduledPickups,
          completedCollections,
          totalWasteCollected:
            wasteSummary[0]?.totalWasteCollected || 0,
          totalAmountPaid:
            paymentSummary[0]?.totalAmountPaid || 0,
        },
        statusOverview,
        recentRequests,
      },
    });
  } catch (error) {
    console.error("Customer dashboard error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve customer dashboard data.",
    });
  }
});

// Get Active Waste Categories
router.get("/waste-categories", verifyToken, async (req, res) => {
  try {
    const categories = await WasteCategory.find({ isActive: true })
      .select("name description image pricePerKg")
      .sort({ name: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Active waste categories retrieved successfully.",
      data: categories,
    });
  } catch (error) {
    console.error("Customer waste categories error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve waste categories.",
    });
  }
});

// Get Active Collection Areas
router.get("/collection-areas", verifyToken, async (req, res) => {
  try {
    const areas = await CollectionArea.find({ isActive: true })
      .select("areaName cityOrDistrict description")
      .sort({ cityOrDistrict: 1, areaName: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Active collection areas retrieved successfully.",
      data: areas,
    });
  } catch (error) {
    console.error("Customer collection areas error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve collection areas.",
    });
  }
});

// Create Customer Collection Request
router.post("/requests", verifyToken, verifyRole("CUSTOMER"), async (req, res) => {
  try {
    const customerId = req.user.id;

    if (!customerId) {
      return res.status(401).json({
        success: false,
        message: "Invalid customer authentication.",
      });
    }

    const {
      items,
      area,
      pickupAddress,
      preferredPickupDate,
      preferredTimeSlot,
      additionalInstructions = "",
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Select at least one waste category.",
      });
    }

    if (!area || !pickupAddress?.trim() ||
        !preferredPickupDate || !preferredTimeSlot?.trim()) {
      return res.status(400).json({
        success: false,
        message: "All required pickup information must be provided.",
      });
    }

    if (pickupAddress.trim().length > 500) {
      return res.status(400).json({
        success: false,
        message: "Pickup address cannot exceed 500 characters.",
      });
    }

    if (additionalInstructions.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Additional instructions cannot exceed 1000 characters.",
      });
    }

    const pickupDate = new Date(preferredPickupDate);

    if (
      Number.isNaN(pickupDate.getTime()) ||
      pickupDate <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Preferred pickup date must be in the future.",
      });
    }

    const categoryIds = items.map((item) => item.category);

    if (
      categoryIds.some((id) => typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) ||
      new Set(categoryIds).size !== categoryIds.length
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid or duplicate waste category selected.",
      });
    }

    const activeArea = await CollectionArea.findOne({
      _id: area,
      isActive: true,
    }).lean();

    if (!activeArea) {
      return res.status(400).json({
        success: false,
        message: "Selected collection area is unavailable.",
      });
    }

    const activeCategories = await WasteCategory.find({
      _id: { $in: categoryIds },
      isActive: true,
    }).lean();

    if (activeCategories.length !== categoryIds.length) {
      return res.status(400).json({
        success: false,
        message: "One or more selected categories are unavailable.",
      });
    }

    const categoryMap = new Map(
      activeCategories.map((category) => [
        category._id.toString(),
        category,
      ])
    );

    let estimatedFee = 0;

    const requestItems = [];

    for (const item of items) {
      const category = categoryMap.get(item.category);
      const weight = Number(item.estimatedWeightKg);

      if (!category || !Number.isFinite(weight) || weight <= 0) {
        return res.status(400).json({
          success: false,
          message: "Each category must have a valid estimated weight.",
        });
      }

      const description = item.description?.trim() || "";

      if (description.length > 500) {
        return res.status(400).json({
          success: false,
          message: "Item description cannot exceed 500 characters.",
        });
      }

      const itemFee = weight * category.pricePerKg;
      estimatedFee += itemFee;

      requestItems.push({
        category: category._id,
        categoryName: category.name,
        pricePerKg: category.pricePerKg,
        estimatedWeightKg: weight,
        description,
        wasteImage: item.wasteImage?.trim() || "",
      });
    }

    const requestNumber = `SWR-${Date.now()}-${randomBytes(3)
      .toString("hex")
      .toUpperCase()}`;

    const collectionRequest = await CollectionRequest.create({
      requestNumber,
      customer: customerId,
      items: requestItems,
      area: activeArea._id,
      areaName: activeArea.areaName,
      pickupAddress: pickupAddress.trim(),
      preferredPickupDate: pickupDate,
      preferredTimeSlot: preferredTimeSlot.trim(),
      additionalInstructions: additionalInstructions.trim(),
      estimatedFee: Number(estimatedFee.toFixed(2)),
      status: "REQUESTED",
      paymentStatus: "UNPAID",
    });

    return res.status(201).json({
      success: true,
      message: "Waste collection request submitted successfully.",
      data: collectionRequest,
    });
  } catch (error) {
    console.error("Create collection request error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create collection request.",
    });
  }
});

export default router;
