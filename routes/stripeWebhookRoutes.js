import express from "express";
import mongoose from "mongoose";
import Stripe from "stripe";
import Payment from "../models/Payment.js";
import CollectionRequest from "../models/CollectionRequest.js";
import StripeWebhookEvent from "../models/StripeWebhookEvent.js";
import Notification from "../models/Notification.js";

const router = express.Router();

router.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!secretKey || !webhookSecret) {
      return res.status(503).send("Stripe webhook is not configured.");
    }

    const stripe = new Stripe(secretKey);
    let event;

    try {
      const signature = req.headers["stripe-signature"];
      event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
    } catch (error) {
      console.error("Stripe webhook signature verification failed:", error.message);
      return res.status(400).send("Invalid Stripe webhook signature.");
    }

    const supportedEvents = [
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
      "checkout.session.async_payment_failed",
      "checkout.session.expired",
    ];

    if (!supportedEvents.includes(event.type)) {
      return res.status(200).json({ received: true });
    }

    const checkoutSession = event.data.object;
    const session = await mongoose.startSession();

    try {
      await session.withTransaction(async () => {
        const alreadyProcessed = await StripeWebhookEvent.findOne({
          eventId: event.id,
        }).session(session);

        if (alreadyProcessed) return;

        const payment = await Payment.findOne({
          $or: [
            { stripeCheckoutSessionId: checkoutSession.id },
            ...(checkoutSession.metadata?.paymentId
              ? [{ _id: checkoutSession.metadata.paymentId }]
              : []),
          ],
        }).session(session);

        if (!payment) {
          throw new Error("Payment record was not found for Stripe Checkout Session.");
        }

        const collectionRequest = await CollectionRequest.findOne({
          _id: payment.collectionRequest,
          customer: payment.customer,
        }).session(session);

        if (!collectionRequest) {
          throw new Error("Related collection request was not found.");
        }

        if (
          checkoutSession.metadata?.collectionRequestId !== payment.collectionRequest.toString() ||
          checkoutSession.metadata?.customerId !== payment.customer
        ) {
          throw new Error("Stripe metadata does not match the payment record.");
        }

        if (
          event.type === "checkout.session.completed" ||
          event.type === "checkout.session.async_payment_succeeded"
        ) {
          if (checkoutSession.payment_status === "paid") {
            const expectedAmount = Math.round(payment.amount * 100);

            if (
              checkoutSession.currency !== payment.currency ||
              checkoutSession.amount_total !== expectedAmount
            ) {
              throw new Error("Stripe payment amount or currency does not match the stored payment.");
            }

            if (payment.status !== "PAID") {
              payment.status = "PAID";
              payment.stripePaymentIntentId =
                typeof checkoutSession.payment_intent === "string"
                  ? checkoutSession.payment_intent
                  : checkoutSession.payment_intent?.id || "";
              payment.transactionId = payment.stripePaymentIntentId || checkoutSession.id;
              payment.paidAt = new Date();
              await payment.save({ session });

              collectionRequest.paymentStatus = "PAID";
              collectionRequest.status = "PAID";
              await collectionRequest.save({ session });

              try {
                await Notification.create(
                  [
                    {
                      recipient: String(collectionRequest.customer),
                      recipientRole: "CUSTOMER",
                      title: "Payment completed successfully",
                      message: `Your payment of ৳${payment.amount.toFixed(2)} for request ${collectionRequest.requestNumber} has been verified and received.`,
                      type: "PAYMENT",
                      relatedRequest: collectionRequest._id,
                    },
                  ],
                  { session }
                );
              } catch (notificationError) {
                console.error("Payment notification creation failed:", notificationError);
              }
            }
          }
        } else if (
          event.type === "checkout.session.async_payment_failed" ||
          event.type === "checkout.session.expired"
        ) {
          if (payment.status !== "PAID") {
            payment.status = "FAILED";
            await payment.save({ session });

            collectionRequest.paymentStatus = "FAILED";
            if (collectionRequest.status !== "PAID") {
              collectionRequest.status = "AWAITING_PAYMENT";
            }
            await collectionRequest.save({ session });
          }
        }

        await StripeWebhookEvent.create(
          [{ eventId: event.id, eventType: event.type }],
          { session }
        );
      });

      return res.status(200).json({ received: true });
    } catch (error) {
      console.error("Stripe webhook processing error:", error);
      return res.status(500).send("Webhook processing failed.");
    } finally {
      await session.endSession();
    }
  }
);

export default router;
