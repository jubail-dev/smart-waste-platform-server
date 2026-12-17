
import express from "express";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";

const router = express.Router();

// Customer Dashboard Overview
router.get("/dashboard", verifyToken, async (req, res) => {
  try {
    const customerId = req.user.id;

    if (!mongoose.Types.ObjectId.isValid(customerId) && !customerId) {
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

      CollectionRequest.find(customerFilter)
        .sort({ createdAt: -1 })
        .limit(5)
        .select(
          "requestNumber items areaName pickupAddress preferredPickupDate preferredTimeSlot estimatedFee finalFee status paymentStatus createdAt"
        )
        .lean(),
    ]);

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

export default router;
