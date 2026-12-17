import mongoose from "mongoose";

const verifyRole = (...allowedRoles) => {
  const normalizedAllowedRoles = allowedRoles.map((role) =>
    String(role).toUpperCase()
  );

  return async (req, res, next) => {
    try {
      if (typeof req.user?.id !== "string" || !req.user.id.trim()) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized. Verified user ID is missing.",
        });
      }

      const userCollection = mongoose.connection.collection("user");
      const userId = req.user.id;
      const idConditions = [{ _id: userId }];

      // Better Auth MongoDB records may use either a string ID or ObjectId.
      if (mongoose.isValidObjectId(userId)) {
        idConditions.unshift({
          _id: new mongoose.Types.ObjectId(userId),
        });
      }

      const user = await userCollection.findOne(
        { $or: idConditions },
        { projection: { role: 1, isActive: 1 } }
      );

      if (!user) {
        return res.status(401).json({
          success: false,
          message: "User account not found.",
        });
      }

      if (user.isActive === false) {
        return res.status(403).json({
          success: false,
          message: "Access denied. This account has been deactivated.",
        });
      }

      const userRole = String(user.role || "CUSTOMER").toUpperCase();

      if (!normalizedAllowedRoles.includes(userRole)) {
        return res.status(403).json({
          success: false,
          message: "Access denied. You do not have permission.",
        });
      }

      req.user.role = userRole;

      return next();
    } catch (error) {
      console.error("Role verification failed:", error);

      return res.status(500).json({
        success: false,
        message: "Failed to verify user permissions.",
      });
    }
  };
};

export default verifyRole;
