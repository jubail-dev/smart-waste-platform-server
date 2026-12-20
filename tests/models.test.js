import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import CollectionArea from "../models/CollectionArea.js";
import CollectionRequest from "../models/CollectionRequest.js";
import Notification from "../models/Notification.js";
import Payment from "../models/Payment.js";
import RecyclingCenter from "../models/RecyclingCenter.js";
import RecyclingRecord from "../models/RecyclingRecord.js";
import StripeWebhookEvent from "../models/StripeWebhookEvent.js";
import WasteCategory from "../models/WasteCategory.js";

test("CollectionArea requires its main fields", async () => {
  const area = new CollectionArea({});
  await assert.rejects(area.validate(), (error) => {
    assert.ok(error.errors.areaName);
    assert.ok(error.errors.cityOrDistrict);
    assert.ok(error.errors.description);
    return true;
  });
});

test("CollectionArea trims text and defaults to active", async () => {
  const area = new CollectionArea({
    areaName: "  Savar  ",
    cityOrDistrict: "  Dhaka  ",
    description: "  Collection area  ",
  });

  assert.equal(area.areaName, "Savar");
  assert.equal(area.cityOrDistrict, "Dhaka");
  assert.equal(area.description, "Collection area");
  assert.equal(area.isActive, true);
  await area.validate();
});

test("WasteCategory rejects a negative price", async () => {
  const category = new WasteCategory({
    name: "Plastic",
    description: "Plastic waste",
    image: "https://example.com/plastic.png",
    pricePerKg: -1,
  });

  await assert.rejects(category.validate(), (error) => Boolean(error.errors.pricePerKg));
});

test("WasteCategory allows no more than 20 accepted waste examples", async () => {
  const category = new WasteCategory({
    name: "Paper",
    description: "Paper waste",
    image: "https://example.com/paper.png",
    pricePerKg: 5,
    acceptedWasteExamples: Array.from({ length: 21 }, (_, index) => `Item ${index}`),
  });

  await assert.rejects(category.validate(), (error) => Boolean(error.errors.acceptedWasteExamples));
});

test("WasteCategory defaults to active with an empty examples list", async () => {
  const category = new WasteCategory({
    name: "Metal",
    description: "Metal waste",
    image: "https://example.com/metal.png",
    pricePerKg: 10,
  });

  assert.equal(category.isActive, true);
  assert.deepEqual(category.acceptedWasteExamples, []);
  await category.validate();
});

test("CollectionRequest rejects an unsupported status", async () => {
  const request = new CollectionRequest({
    requestNumber: "SWR-TEST-001",
    customer: "customer@example.com",
    items: [{
      category: new mongoose.Types.ObjectId(),
      categoryName: "Plastic",
      pricePerKg: 10,
      estimatedWeightKg: 2,
    }],
    area: new mongoose.Types.ObjectId(),
    areaName: "Savar",
    pickupAddress: "Savar, Dhaka",
    preferredPickupDate: new Date(),
    preferredTimeSlot: "Morning",
    estimatedFee: 20,
    status: "UNKNOWN",
  });

  await assert.rejects(request.validate(), (error) => Boolean(error.errors.status));
});

test("CollectionRequest requires at least one waste item", async () => {
  const request = new CollectionRequest({
    requestNumber: "SWR-TEST-002",
    customer: "customer@example.com",
    items: [],
    area: new mongoose.Types.ObjectId(),
    areaName: "Savar",
    pickupAddress: "Savar, Dhaka",
    preferredPickupDate: new Date(),
    preferredTimeSlot: "Morning",
    estimatedFee: 0,
  });

  await assert.rejects(request.validate(), (error) => Boolean(error.errors.items));
});

test("Notification rejects an unsupported recipient role", async () => {
  const notification = new Notification({
    recipient: "customer@example.com",
    recipientRole: "GUEST",
    title: "Test",
    message: "Test notification",
  });

  await assert.rejects(notification.validate(), (error) => Boolean(error.errors.recipientRole));
});

test("Notification defaults to SYSTEM and unread", async () => {
  const notification = new Notification({
    recipient: "customer@example.com",
    recipientRole: "CUSTOMER",
    title: "Test",
    message: "Test notification",
  });

  assert.equal(notification.type, "SYSTEM");
  assert.equal(notification.isRead, false);
  await notification.validate();
});

test("Payment rejects a negative amount", async () => {
  const payment = new Payment({
    collectionRequest: new mongoose.Types.ObjectId(),
    customer: "customer@example.com",
    amount: -10,
  });

  await assert.rejects(payment.validate(), (error) => Boolean(error.errors.amount));
});

test("Payment defaults to BDT and UNPAID", async () => {
  const payment = new Payment({
    collectionRequest: new mongoose.Types.ObjectId(),
    customer: "customer@example.com",
    amount: 100,
  });

  assert.equal(payment.currency, "bdt");
  assert.equal(payment.status, "UNPAID");
  await payment.validate();
});

test("RecyclingCenter requires its name and city", async () => {
  const center = new RecyclingCenter({});
  await assert.rejects(center.validate(), (error) => {
    assert.ok(error.errors.centerName);
    assert.ok(error.errors.cityOrDistrict);
    return true;
  });
});

test("RecyclingCenter applies its active default", async () => {
  const center = new RecyclingCenter({
    centerName: "Savar Recycling Center",
    cityOrDistrict: "Dhaka",
  });

  assert.equal(center.isActive, true);
  await center.validate();
});

test("RecyclingRecord rejects negative actual weight", async () => {
  const record = new RecyclingRecord({
    collectionRequest: new mongoose.Types.ObjectId(),
    wasteCategory: new mongoose.Types.ObjectId(),
    categoryName: "Plastic",
    actualWeightKg: -1,
    recyclableWeightKg: 0,
    nonRecyclableWeightKg: 1,
  });

  await assert.rejects(record.validate(), (error) => Boolean(error.errors.actualWeightKg));
});

test("RecyclingRecord defaults to pending", async () => {
  const record = new RecyclingRecord({
    collectionRequest: new mongoose.Types.ObjectId(),
    wasteCategory: new mongoose.Types.ObjectId(),
    categoryName: "Plastic",
    actualWeightKg: 2,
    recyclableWeightKg: 1,
    nonRecyclableWeightKg: 1,
  });

  assert.equal(record.processingStatus, "PENDING");
  await record.validate();
});

test("StripeWebhookEvent requires event ID and event type", async () => {
  const event = new StripeWebhookEvent({});
  await assert.rejects(event.validate(), (error) => {
    assert.ok(error.errors.eventId);
    assert.ok(error.errors.eventType);
    return true;
  });
});
