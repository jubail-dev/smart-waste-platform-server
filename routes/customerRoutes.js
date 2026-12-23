
import express from "express";
import mongoose from "mongoose";
import { randomBytes } from "crypto";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import CollectionRequest from "../models/CollectionRequest.js";
import Payment from "../models/Payment.js";
import WasteCategory from "../models/WasteCategory.js";
import CollectionArea from "../models/CollectionArea.js";
import RecyclingRecord from "../models/RecyclingRecord.js";
import Notification from "../models/Notification.js";

const createNotificationsSafely = async (notifications) => {
  if (!notifications.length) return;
  try {
    await Notification.insertMany(notifications);
  } catch (error) {
    console.error("Notification creation failed:", error);
  }
};

const getOperatorSummaryById = async (operatorId) => {
  if (!operatorId) return null;

  const idConditions = [{ _id: String(operatorId) }];
  if (mongoose.isValidObjectId(String(operatorId))) {
    idConditions.unshift({ _id: new mongoose.Types.ObjectId(String(operatorId)) });
  }

  const operator = await mongoose.connection.collection("user").findOne(
    { $or: idConditions, role: "OPERATOR" },
    { projection: { name: 1, email: 1, phone: 1 } }
  );

  return operator
    ? {
        name: operator.name || "",
        email: operator.email || "",
        phone: operator.phone || "",
      }
    : null;
};

const getActiveAdminNotifications = async ({ title, message, relatedRequest }) => {
  try {
    const admins = await mongoose.connection
      .collection("user")
      .find(
        { role: "ADMIN", isActive: { $ne: false } },
        { projection: { _id: 1 } }
      )
      .toArray();

    return admins.map((admin) => ({
      recipient: String(admin._id),
      recipientRole: "ADMIN",
      title,
      message,
      type: "REQUEST",
      relatedRequest,
    }));
  } catch (error) {
    console.error("Admin notification recipients could not be loaded:", error);
    return [];
  }
};

const router = express.Router();

// Every endpoint in this router is reserved for authenticated Customers.
router.use(verifyToken, verifyRole("CUSTOMER"));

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
router.get("/dashboard", async (req, res) => {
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
router.get("/waste-categories", async (req, res) => {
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
router.get("/collection-areas", async (req, res) => {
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

// Customer profile: expose only the authenticated customer's own account details.
router.get("/profile", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.user.id)) {
      return res.status(401).json({ success: false, message: "Invalid customer account." });
    }

    const customer = await mongoose.connection.collection("user").findOne(
      { _id: new mongoose.Types.ObjectId(req.user.id) },
      { projection: { name: 1, email: 1, phone: 1, image: 1, createdAt: 1 } }
    );

    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer profile was not found." });
    }

    return res.status(200).json({
      success: true,
      message: "Customer profile retrieved successfully.",
      data: {
        id: String(customer._id),
        name: customer.name || "",
        email: customer.email || req.user.email || "",
        phone: customer.phone || "",
        image: customer.image || "",
        createdAt: customer.createdAt || null,
      },
    });
  } catch (error) {
    console.error("Customer profile retrieval error:", error);
    return res.status(500).json({ success: false, message: "Failed to retrieve customer profile." });
  }
});

// Customers can update their own name and phone number. Email and role remain protected.
router.patch("/profile", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.user.id)) {
      return res.status(401).json({ success: false, message: "Invalid customer account." });
    }

    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const phone = typeof req.body.phone === "string" ? req.body.phone.trim() : "";

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ success: false, message: "Name must be between 2 and 80 characters." });
    }

    if (!phone || phone.length > 25 || !/^[+()\d\s.-]+$/.test(phone) || phone.replace(/\D/g, "").length < 7) {
      return res.status(400).json({ success: false, message: "Enter a valid phone number." });
    }

    const customer = await mongoose.connection.collection("user").findOneAndUpdate(
      { _id: new mongoose.Types.ObjectId(req.user.id), role: "CUSTOMER" },
      { $set: { name, phone, updatedAt: new Date() } },
      {
        returnDocument: "after",
        projection: { name: 1, email: 1, phone: 1, image: 1, createdAt: 1 },
      }
    );

    const updatedCustomer = customer?.value || customer;
    if (!updatedCustomer) {
      return res.status(404).json({ success: false, message: "Customer profile was not found." });
    }

    return res.status(200).json({
      success: true,
      message: "Your profile has been updated successfully.",
      data: {
        id: String(updatedCustomer._id),
        name: updatedCustomer.name || "",
        email: updatedCustomer.email || req.user.email || "",
        phone: updatedCustomer.phone || "",
        image: updatedCustomer.image || "",
        createdAt: updatedCustomer.createdAt || null,
      },
    });
  } catch (error) {
    console.error("Customer profile update error:", error);
    return res.status(500).json({ success: false, message: "Failed to update customer profile." });
  }
});

// Get payment history for the authenticated customer.
router.get("/payments", async (req, res) => {
  try {
    const payments = await Payment.find({ customer: req.user.id })
      .populate("collectionRequest", "requestNumber status paymentStatus")
      .sort({ paidAt: -1, createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Customer payment history retrieved successfully.",
      data: payments.map((payment) => ({
        _id: payment._id,
        requestNumber: payment.collectionRequest?.requestNumber || "Request unavailable",
        requestId: payment.collectionRequest?._id || null,
        transactionId: payment.transactionId || payment.stripePaymentIntentId || payment.stripeCheckoutSessionId || "",
        amount: payment.amount,
        currency: payment.currency,
        paymentMethod: payment.paymentMethod,
        status: payment.status,
        paidAt: payment.paidAt,
        createdAt: payment.createdAt,
      })),
    });
  } catch (error) {
    console.error("Customer payment history error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve payment history.",
    });
  }
});

// Get all collection requests belonging to the authenticated customer.
router.get("/requests", async (req, res) => {
  try {
    const requests = await CollectionRequest.find({ customer: req.user.id })
      .select("requestNumber items areaName pickupAddress preferredPickupDate preferredTimeSlot estimatedFee finalFee status paymentStatus createdAt updatedAt")
      .sort({ createdAt: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Customer collection requests retrieved successfully.",
      data: requests,
    });
  } catch (error) {
    console.error("Customer requests error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve collection requests.",
    });
  }
});

// Get one collection request owned by the authenticated customer.
router.get("/requests/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid collection request ID.",
      });
    }

    const collectionRequest = await CollectionRequest.findOne({
      _id: req.params.id,
      customer: req.user.id,
    }).lean();

    if (!collectionRequest) {
      return res.status(404).json({
        success: false,
        message: "Collection request not found.",
      });
    }

    const [recycling, assignedOperatorDetails] = await Promise.all([
      RecyclingRecord.find({
        collectionRequest: collectionRequest._id,
      }).sort({ createdAt: 1 }).lean(),
      getOperatorSummaryById(collectionRequest.assignedOperator),
    ]);

    return res.status(200).json({
      success: true,
      message: "Collection request retrieved successfully.",
      data: { ...collectionRequest, assignedOperatorDetails, recycling },
    });
  } catch (error) {
    console.error("Customer request details error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve collection request details.",
    });
  }
});

// Cancel a customer's own request while it is still eligible for cancellation.
router.patch("/requests/:id/cancel", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid collection request ID." });
    }

    const existingRequest = await CollectionRequest.findOne({
      _id: id,
      customer: req.user.id,
    }).select("status requestNumber assignedOperator").lean();

    if (!existingRequest) {
      return res.status(404).json({ success: false, message: "Collection request not found." });
    }

    if (!["REQUESTED", "APPROVED", "SCHEDULED"].includes(existingRequest.status)) {
      return res.status(409).json({ success: false, message: "This request can no longer be cancelled." });
    }

    const cancelledRequest = await CollectionRequest.findOneAndUpdate(
      {
        _id: id,
        customer: req.user.id,
        status: existingRequest.status,
      },
      {
        $set: { status: "CANCELLED" },
        $push: {
          statusHistory: {
            status: "CANCELLED",
            changedAt: new Date(),
            note: "Cancelled by customer",
          },
        },
      },
      { new: true, runValidators: true }
    ).select("requestNumber status paymentStatus updatedAt statusHistory").lean();

    if (!cancelledRequest) {
      return res.status(409).json({ success: false, message: "This request status changed. Refresh and try again." });
    }

    const cancellationNotifications = await getActiveAdminNotifications({
      title: "Customer cancelled a collection request",
      message: `Request ${cancelledRequest.requestNumber} was cancelled by its customer.`,
      relatedRequest: cancelledRequest._id,
    });

    if (existingRequest.assignedOperator) {
      cancellationNotifications.push({
        recipient: String(existingRequest.assignedOperator),
        recipientRole: "OPERATOR",
        title: "Assigned collection request cancelled",
        message: `Request ${cancelledRequest.requestNumber} was cancelled by its customer and is no longer assigned to you.`,
        type: "REQUEST",
        relatedRequest: cancelledRequest._id,
      });
    }

    await createNotificationsSafely(cancellationNotifications);

    return res.status(200).json({
      success: true,
      message: "Your collection request has been cancelled successfully.",
      data: cancelledRequest,
    });
  } catch (error) {
    console.error("Customer request cancellation error:", error);
    return res.status(500).json({ success: false, message: "Failed to cancel the collection request." });
  }
});
// Create Customer Collection Request
router.post("/requests", async (req, res) => {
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

    if (
      typeof additionalInstructions !== "string" ||
      additionalInstructions.length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Additional instructions must be a string of 1000 characters or fewer.",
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

      if (
        item.description !== undefined &&
        item.description !== null &&
        typeof item.description !== "string"
      ) {
        return res.status(400).json({
          success: false,
          message: "Item description must be a string.",
        });
      }

      if (
        item.wasteImage !== undefined &&
        item.wasteImage !== null &&
        typeof item.wasteImage !== "string"
      ) {
        return res.status(400).json({
          success: false,
          message: "Waste image must be a string URL.",
        });
      }

      const description = typeof item.description === "string" ? item.description.trim() : "";

      if (description.length > 500) {
        return res.status(400).json({
          success: false,
          message: "Item description cannot exceed 500 characters.",
        });
      }

      const wasteImage = typeof item.wasteImage === "string" ? item.wasteImage.trim() : "";

      if (wasteImage.length > 1000) {
        return res.status(400).json({
          success: false,
          message: "Waste image URL cannot exceed 1000 characters.",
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
        wasteImage,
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

    const requestNotifications = await getActiveAdminNotifications({
      title: "New waste collection request",
      message: `A new collection request ${collectionRequest.requestNumber} has been submitted and is waiting for review.`,
      relatedRequest: collectionRequest._id,
    });
    await createNotificationsSafely(requestNotifications);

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


// Create or resume a Stripe Checkout Session for the customer's collected request.
router.post(
  "/requests/:id/pay",
  async (req, res) => {
    let payment;

    try {
      const customerId = req.user.id;
      const { id } = req.params;

      if (!mongoose.isValidObjectId(id)) {
        return res.status(400).json({
          success: false,
          message: "Invalid collection request ID.",
        });
      }

      if (!process.env.STRIPE_SECRET_KEY) {
        return res.status(503).json({
          success: false,
          message: "Stripe payment is not configured on the server.",
        });
      }

      const collectionRequest = await CollectionRequest.findOne({
        _id: id,
        customer: customerId,
      });

      if (!collectionRequest) {
        return res.status(404).json({
          success: false,
          message: "Collection request not found.",
        });
      }

      if (collectionRequest.status === "PAID" || collectionRequest.paymentStatus === "PAID") {
        return res.status(409).json({
          success: false,
          message: "This collection request has already been paid.",
        });
      }

      if (collectionRequest.status !== "AWAITING_PAYMENT" ||
          !Number.isFinite(collectionRequest.finalFee) ||
          collectionRequest.finalFee <= 0) {
        return res.status(400).json({
          success: false,
          message: "Payment is available only after the operator calculates the final fee.",
        });
      }

      const stripe = (await import("stripe")).default;
      const stripeClient = new stripe(process.env.STRIPE_SECRET_KEY);

      payment = await Payment.findOne({
        collectionRequest: collectionRequest._id,
        customer: customerId,
      });

      if (payment?.status === "PAID") {
        return res.status(409).json({
          success: false,
          message: "This collection request has already been paid.",
        });
      }

      if (payment?.stripeCheckoutSessionId && payment.status === "PENDING") {
        const previousSession = await stripeClient.checkout.sessions.retrieve(
          payment.stripeCheckoutSessionId
        );

        if (previousSession.status === "open" && previousSession.url) {
          return res.status(200).json({
            success: true,
            message: "Your existing Stripe Checkout Session is ready.",
            data: { checkoutUrl: previousSession.url },
          });
        }
      }

      if (!payment) {
        payment = await Payment.create({
          collectionRequest: collectionRequest._id,
          customer: customerId,
          amount: Number(collectionRequest.finalFee.toFixed(2)),
          currency: "bdt",
          paymentMethod: "stripe",
          status: "PENDING",
        });
      } else {
        payment.amount = Number(collectionRequest.finalFee.toFixed(2));
        payment.currency = "bdt";
        payment.status = "PENDING";
        payment.stripeCheckoutSessionId = undefined;
        await payment.save();
      }

      const clientUrl = process.env.CLIENT_SIDE_URL?.replace(/\/$/, "");

      if (!clientUrl) {
        return res.status(500).json({
          success: false,
          message: "Client application URL is not configured.",
        });
      }

      const amountInPoisha = Math.round(payment.amount * 100);

      const checkoutSession = await stripeClient.checkout.sessions.create({
        mode: "payment",
        allowed_payment_method_types: ["card"],
        client_reference_id: collectionRequest._id.toString(),
        metadata: {
          paymentId: payment._id.toString(),
          collectionRequestId: collectionRequest._id.toString(),
          customerId,
          requestNumber: collectionRequest.requestNumber,
        },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "bdt",
              unit_amount: amountInPoisha,
              product_data: {
                name: "Waste Collection Service",
                description: "Payment for request " + collectionRequest.requestNumber,
              },
            },
          },
        ],
        success_url: clientUrl + "/dashboard/payments/success?session_id={CHECKOUT_SESSION_ID}",
        cancel_url: clientUrl + "/dashboard/payments/cancel",
      });

      payment.stripeCheckoutSessionId = checkoutSession.id;
      await payment.save();

      collectionRequest.paymentStatus = "PENDING";
      await collectionRequest.save();

      return res.status(201).json({
        success: true,
        message: "Stripe Checkout Session created successfully.",
        data: { checkoutUrl: checkoutSession.url },
      });
    } catch (error) {
      if (error?.code === 11000 && error?.keyPattern?.collectionRequest) {
        return res.status(409).json({
          success: false,
          message: "A payment is already being initialized for this collection request. Please retry shortly.",
        });
      }

      console.error("Create Stripe Checkout Session error:", error);

      if (payment && payment.status !== "PAID") {
        payment.status = "FAILED";
        await payment.save().catch((saveError) => {
          console.error("Payment status update error:", saveError);
        });
      }

      return res.status(500).json({
        success: false,
        message: "Unable to start Stripe Checkout. Please try again.",
      });
    }
  }
);

export default router;
