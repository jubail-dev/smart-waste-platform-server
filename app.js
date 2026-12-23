import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";

import { connectDatabase } from "./db/connect.js";
import verifyToken from "./middlewares/verifyToken.js";
import customerRoutes from "./routes/customerRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import operatorRoutes from "./routes/operatorRoutes.js";
import stripeWebhookRoutes from "./routes/stripeWebhookRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import publicRoutes from "./routes/publicRoutes.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";

dotenv.config();

const app = express();

// Trust only Vercel's single edge proxy so express-rate-limit identifies clients
// from X-Forwarded-For without allowing clients to spoof their own IP.
app.set("trust proxy", 1);

// Security middleware
app.use(helmet());

// CORS middleware
app.use(
  cors({
    origin: process.env.CLIENT_SIDE_URL,
    credentials: true,
  })
);

// Ensure MongoDB is ready before any DB-backed API route, including the Stripe
// webhook. Mounted on /api only so GET / stays a DB-free health check, and before
// express.json() so the webhook still receives the unparsed raw body.
app.use("/api", async (req, res, next) => {
  try {
    await connectDatabase();
    return next();
  } catch (error) {
    console.error("Database connection failed:", error.message);
    return res.status(503).json({
      success: false,
      message: "Database is temporarily unavailable. Please try again shortly.",
    });
  }
});

// Stripe requires the unparsed raw request body to verify webhook signatures.
app.use("/api/stripe", stripeWebhookRoutes);

// Request body middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rate limiter
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: (req) => req.path.startsWith("/notifications"),
  handler: (req, res) => {
    return res.status(429).json({
      success: false,
      message: "Too many API requests. Please wait a moment and try again.",
    });
  },
});

app.use("/api", limiter);

// Health check route
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Smart Waste Platform API is running!",
  });
});

// Protected test route
app.get("/api/protected", verifyToken, (req, res) => {
  res.status(200).json({
    success: true,
    message: "Token verified successfully!",
    user: req.user,
  });
});

// Public routes
app.use("/api/public", publicRoutes);

// Authenticated image uploads (Cloudinary)
app.use("/api/uploads", uploadRoutes);

// Authenticated notifications for Admin, Operator, and Customer
app.use("/api/notifications", notificationRoutes);

// Customer routes
app.use("/api/customer", customerRoutes);

// Admin routes
app.use("/api/admin", adminRoutes);
app.use("/api/operator", operatorRoutes);

// AI assistant routes
app.use("/api/ai", aiRoutes);

// Consistent JSON responses for unmatched API routes and unexpected errors.
app.use("/api", (req, res) => {
  return res.status(404).json({
    success: false,
    message: "API endpoint not found.",
  });
});

app.use((error, req, res, next) => {
  console.error("Unhandled API error:", error?.message || error);
  if (res.headersSent) return next(error);

  return res.status(500).json({
    success: false,
    message: "An unexpected server error occurred. Please try again.",
  });
});

export default app;
