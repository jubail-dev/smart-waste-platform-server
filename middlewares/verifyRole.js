
import mongoose from "mongoose";

const verifyRole = (...allowedRoles) => {
  return async (req, res, next) => {
    try {
      if (!req.user?.email) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized. User information is missing.",
        });
      }

      const userCollection = mongoose.connection.collection("user");

      const user = await userCollection.findOne(
        { email: req.user.email },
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

      if (!allowedRoles.includes(userRole)) {
        return res.status(403).json({
          success: false,
          message: "Access denied. You do not have permission.",
        });
      }

      req.user.role = userRole;

      next();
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
