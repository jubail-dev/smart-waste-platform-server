import express from "express";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";
import Notification from "../models/Notification.js";

const router = express.Router();

// Notifications are private and available to all three authenticated roles.
router.use(
  verifyToken,
  verifyRole("ADMIN", "OPERATOR", "CUSTOMER")
);

// List only the signed-in user's notifications and unread count.
router.get("/", async (req, res) => {
  try {
    const recipientFilter = {
      recipient: String(req.user.id),
      recipientRole: req.user.role,
    };

    const pageValue = Number.parseInt(req.query.page, 10);
    const limitValue = Number.parseInt(req.query.limit, 10);
    const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1;
    const limit =
      Number.isInteger(limitValue) && limitValue > 0
        ? Math.min(limitValue, 50)
        : 10;

    const filter = { ...recipientFilter };

    if (req.query.isRead === "true") {
      filter.isRead = true;
    } else if (req.query.isRead === "false") {
      filter.isRead = false;
    }

    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select("title message type relatedRequest isRead readAt createdAt")
        .lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({
        ...recipientFilter,
        isRead: false,
      }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Notifications retrieved successfully.",
      data: {
        notifications,
        unreadCount,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Notification list error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve notifications.",
    });
  }
});

// Mark one notification as read or unread, only if it belongs to this user.
const updateReadStatus = async (req, res, isRead) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notification ID.",
      });
    }

    const notification = await Notification.findOneAndUpdate(
      {
        _id: req.params.id,
        recipient: String(req.user.id),
        recipientRole: req.user.role,
      },
      {
        $set: {
          isRead,
          readAt: isRead ? new Date() : null,
        },
      },
      { new: true }
    ).select("title message type relatedRequest isRead readAt createdAt");

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: isRead
        ? "Notification marked as read."
        : "Notification marked as unread.",
      data: notification,
    });
  } catch (error) {
    console.error("Notification read status update error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update notification.",
    });
  }
};

router.patch("/:id/read", (req, res) => updateReadStatus(req, res, true));
router.patch("/:id/unread", (req, res) => updateReadStatus(req, res, false));

// Mark all unread notifications belonging to the signed-in user as read.
router.patch("/read-all", async (req, res) => {
  try {
    const result = await Notification.updateMany(
      {
        recipient: String(req.user.id),
        recipientRole: req.user.role,
        isRead: false,
      },
      {
        $set: {
          isRead: true,
          readAt: new Date(),
        },
      }
    );

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read.",
      data: {
        modifiedCount: result.modifiedCount,
      },
    });
  } catch (error) {
    console.error("Mark all notifications as read error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to mark notifications as read.",
    });
  }
});

export default router;
