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

test("CollectionArea requires its main fields", () => {
  const area = new CollectionArea({});
  const error = area.validateSync();

  assert.ok(error);
  assert.ok(error.errors.areaName);
  assert.ok(error.errors.cityOrDistrict);
  assert.ok(error.errors.description);
});

test("CollectionArea trims text and defaults to active", () => {
  const area = new CollectionArea({
    areaName: "  Savar  ",
    cityOrDistrict: "  Dhaka  ",
    description: "  Collection area  ",
  });

  assert.equal(area.areaName, "Savar");
  assert.equal(area.cityOrDistrict, "Dhaka");
  assert.equal(area.description, "Collection area");
  assert.equal(area.isActive, true);
  assert.equal(area.validateSync(), undefined);
});

test("WasteCategory rejects a negative price", () => {
  const category = new WasteCategory({
    name: "Plastic",
    description: "Plastic waste",
    image: "https://example.com/plastic.png",
    pricePerKg: -1,
  });

  assert.ok(category.validateSync()?.errors.pricePerKg);
});

test("WasteCategory allows no more than 20 accepted waste examples", () => {
  const category = new WasteCategory({
    name: "Paper",
    description: "Paper waste",
    image: "https://example.com/paper.png",
    pricePerKg: 5,
    acceptedWasteExamples: Array.from({ length: 21 }, (_, index) => `Item ${index}`),
  });

  assert.ok(category.validateSync()?.errors.acceptedWasteExamples);
});

test("WasteCategory defaults to active with an empty examples list", () => {
  const category = new WasteCategory({
    name: "Metal",
    description: "Metal waste",
    image: "https://example.com/metal.png",
    pricePerKg: 10,
  });

  assert.equal(category.isActive, true);
  assert.deepEqual(category.acceptedWasteExamples, []);
  assert.equal(category.validateSync(), undefined);
});

test("CollectionRequest rejects an unsupported status", () => {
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

  assert.ok(request.validateSync()?.errors.status);
});

test("CollectionRequest requires at least one waste item", () => {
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

  assert.ok(request.validateSync()?.errors.items);
});

test("Notification rejects an unsupported recipient role", () => {
  const notification = new Notification({
    recipient: "customer@example.com",
    recipientRole: "GUEST",
    title: "Test",
    message: "Test notification",
  });

  assert.ok(notification.validateSync()?.errors.recipientRole);
});

test("Notification defaults to SYSTEM and unread", () => {
  const notification = new Notification({
    recipient: "customer@example.com",
    recipientRole: "CUSTOMER",
    title: "Test",
    message: "Test notification",
  });

  assert.equal(notification.type, "SYSTEM");
  assert.equal(notification.isRead, false);
  assert.equal(notification.validateSync(), undefined);
});

test("Payment rejects a negative amount", () => {
  const payment = new Payment({
    collectionRequest: new mongoose.Types.ObjectId(),
    customer: "customer@example.com",
    amount: -10,
  });

  assert.ok(payment.validateSync()?.errors.amount);
});

test("Payment defaults to BDT and UNPAID", () => {
  const payment = new Payment({
    collectionRequest: new mongoose.Types.ObjectId(),
    customer: "customer@example.com",
    amount: 100,
  });

  assert.equal(payment.currency, "bdt");
  assert.equal(payment.status, "UNPAID");
  assert.equal(payment.validateSync(), undefined);
});

test("RecyclingCenter requires its name and city", () => {
  const center = new RecyclingCenter({});
  const error = center.validateSync();

  assert.ok(error);
  assert.ok(error.errors.centerName);
  assert.ok(error.errors.cityOrDistrict);
});

test("RecyclingCenter applies its active default", () => {
  const center = new RecyclingCenter({
    centerName: "Savar Recycling Center",
    cityOrDistrict: "Dhaka",
  });

  assert.equal(center.isActive, true);
  assert.equal(center.validateSync(), undefined);
});

test("RecyclingRecord rejects negative actual weight", () => {
  const record = new RecyclingRecord({
    collectionRequest: new mongoose.Types.ObjectId(),
    wasteCategory: new mongoose.Types.ObjectId(),
    categoryName: "Plastic",
    actualWeightKg: -1,
    recyclableWeightKg: 0,
    nonRecyclableWeightKg: 1,
  });

  assert.ok(record.validateSync()?.errors.actualWeightKg);
});

test("RecyclingRecord defaults to pending", () => {
  const record = new RecyclingRecord({
    collectionRequest: new mongoose.Types.ObjectId(),
    wasteCategory: new mongoose.Types.ObjectId(),
    categoryName: "Plastic",
    actualWeightKg: 2,
    recyclableWeightKg: 1,
    nonRecyclableWeightKg: 1,
  });

  assert.equal(record.processingStatus, "PENDING");
  assert.equal(record.validateSync(), undefined);
});

test("StripeWebhookEvent requires event ID and event type", () => {
  const event = new StripeWebhookEvent({});
  const error = event.validateSync();

  assert.ok(error);
  assert.ok(error.errors.eventId);
  assert.ok(error.errors.eventType);
});
