import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    collectionRequest: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CollectionRequest",
      required: true,
      unique: true,
    },
    customer: {
      type: String,
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: [0, "Payment amount cannot be negative"],
    },
    currency: {
      type: String,
      default: "bdt",
      lowercase: true,
      trim: true,
    },
    paymentMethod: {
      type: String,
      default: "stripe",
      lowercase: true,
      trim: true,
    },
    stripeCheckoutSessionId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    stripePaymentIntentId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    transactionId: {
      type: String,
      default: "",
      trim: true,
    },
    status: {
      type: String,
      enum: ["UNPAID", "PENDING", "PAID", "FAILED"],
      default: "UNPAID",
    },
    paidAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
