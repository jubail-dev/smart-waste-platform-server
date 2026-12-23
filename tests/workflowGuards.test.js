import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import customerRoutes from "../routes/customerRoutes.js";
import operatorRoutes from "../routes/operatorRoutes.js";
import adminRoutes from "../routes/adminRoutes.js";
import CollectionArea from "../models/CollectionArea.js";
import CollectionRequest from "../models/CollectionRequest.js";
import Notification from "../models/Notification.js";
import RecyclingCenter from "../models/RecyclingCenter.js";
import RecyclingRecord from "../models/RecyclingRecord.js";
import WasteCategory from "../models/WasteCategory.js";

const createResponse = () => ({
  statusCode: null,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
  send(payload) {
    this.body = payload;
    return this;
  },
});

const findHandler = (router, method, path) => {
  const layer = router.stack.find(
    (entry) => entry.route?.path === path && entry.route.methods[method]
  );
  assert.ok(layer, `Route ${method.toUpperCase()} ${path} was not found`);
  return layer.route.stack[layer.route.stack.length - 1].handle;
};

const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

test("operator recycling endpoint rejects edits after COMPLETED status", async (t) => {
  const handler = findHandler(operatorRoutes, "patch", "/requests/:id/recycling");
  const collectionRequest = {
    _id: new mongoose.Types.ObjectId(),
    status: "COMPLETED",
    items: [{ _id: "item-1", category: new mongoose.Types.ObjectId(), categoryName: "Plastic", actualWeightKg: 5 }],
  };

  t.mock.method(CollectionRequest, "findOne", async () => collectionRequest);

  let bulkWriteCalled = false;
  t.mock.method(RecyclingRecord, "bulkWrite", async () => { bulkWriteCalled = true; });

  const req = {
    params: { id: collectionRequest._id.toString() },
    user: { id: "operator-1", role: "OPERATOR" },
    body: {
      items: [{
        itemId: "item-1",
        recyclableWeightKg: 5,
        nonRecyclableWeightKg: 0,
        recyclingCenter: "",
        notes: "changed",
        processingStatus: "PROCESSED",
      }],
    },
  };
  const res = createResponse();
  let nextCalled = false;

  await handler(req, res, () => { nextCalled = true; });

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /read-only/i);
  assert.equal(bulkWriteCalled, false);
  assert.equal(nextCalled, false);
});

test("operator recycling accepts an optional recycling center while validating active centers", async (t) => {
  const handler = findHandler(operatorRoutes, "patch", "/requests/:id/recycling");
  const categoryId = new mongoose.Types.ObjectId();
  const collectionRequest = {
    _id: new mongoose.Types.ObjectId(),
    status: "PAID",
    items: [{ _id: "item-1", category: categoryId, categoryName: "Plastic", actualWeightKg: 5 }],
    save: async () => {},
  };

  t.mock.method(CollectionRequest, "findOne", async () => collectionRequest);
  t.mock.method(RecyclingCenter, "find", () => ({ select: async () => [] }));
  let capturedOperations = null;
  t.mock.method(RecyclingRecord, "bulkWrite", async (operations) => { capturedOperations = operations; });
  t.mock.method(RecyclingRecord, "find", () => ({
    sort: () => ({
      lean: async () => [{
        collectionRequest: collectionRequest._id,
        wasteCategory: categoryId,
        processingStatus: "PROCESSED",
      }],
    }),
  }));
  t.mock.method(Notification, "create", async () => ({}));

  const req = {
    params: { id: collectionRequest._id.toString() },
    user: { id: "operator-1", role: "OPERATOR" },
    body: {
      items: [{
        itemId: "item-1",
        recyclableWeightKg: 3,
        nonRecyclableWeightKg: 2,
        recyclingCenter: "",
        notes: "",
        processingStatus: "PROCESSED",
      }],
    },
  };
  const res = createResponse();

  await handler(req, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(collectionRequest.status, "COMPLETED");
  assert.equal(capturedOperations[0].updateOne.update.$set.recyclingCenter, "");
});

test("operator recycling rejects a non-string recycling center", async (t) => {
  const handler = findHandler(operatorRoutes, "patch", "/requests/:id/recycling");
  const collectionRequest = {
    _id: new mongoose.Types.ObjectId(),
    status: "PAID",
    items: [{ _id: "item-1", category: new mongoose.Types.ObjectId(), categoryName: "Plastic", actualWeightKg: 5 }],
  };
  t.mock.method(CollectionRequest, "findOne", async () => collectionRequest);

  const req = {
    params: { id: collectionRequest._id.toString() },
    user: { id: "operator-1", role: "OPERATOR" },
    body: {
      items: [{
        itemId: "item-1",
        recyclableWeightKg: 5,
        nonRecyclableWeightKg: 0,
        recyclingCenter: 42,
        notes: "",
        processingStatus: "PROCESSED",
      }],
    },
  };
  const res = createResponse();

  await handler(req, res, () => {});

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
});

test("customer request creation rejects non-string additionalInstructions", async (t) => {
  const handler = findHandler(customerRoutes, "post", "/requests");
  const req = {
    user: { id: "customer-1", role: "CUSTOMER" },
    body: {
      items: [{ category: new mongoose.Types.ObjectId().toString(), estimatedWeightKg: 2 }],
      area: new mongoose.Types.ObjectId().toString(),
      pickupAddress: "House 1, Road 2",
      preferredPickupDate: futureDate,
      preferredTimeSlot: "08:00 AM - 11:00 AM",
      additionalInstructions: { malicious: true },
    },
  };
  const res = createResponse();

  await handler(req, res, () => {});

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /string/i);
});

test("customer request creation rejects non-string item description", async (t) => {
  const handler = findHandler(customerRoutes, "post", "/requests");
  const categoryId = new mongoose.Types.ObjectId();
  const areaId = new mongoose.Types.ObjectId();

  t.mock.method(CollectionArea, "findOne", () => ({ lean: async () => ({ _id: areaId, areaName: "Savar" }) }));
  t.mock.method(WasteCategory, "find", () => ({
    lean: async () => [{ _id: categoryId, name: "Plastic", pricePerKg: 25, isActive: true }],
  }));

  const req = {
    user: { id: "customer-1", role: "CUSTOMER" },
    body: {
      items: [{ category: categoryId.toString(), estimatedWeightKg: 2, description: ["bad"] }],
      area: areaId.toString(),
      pickupAddress: "House 1, Road 2",
      preferredPickupDate: futureDate,
      preferredTimeSlot: "08:00 AM - 11:00 AM",
      additionalInstructions: "",
    },
  };
  const res = createResponse();

  await handler(req, res, () => {});

  assert.equal(res.statusCode, 400);
  assert.match(res.body.message, /description must be a string/i);
});

test("admin area creation rejects duplicate area and city", async (t) => {
  const handler = findHandler(adminRoutes, "post", "/areas");
  t.mock.method(CollectionArea, "findOne", () => ({ lean: async () => ({ _id: new mongoose.Types.ObjectId() }) }));

  const req = {
    user: { id: "admin-1", role: "ADMIN" },
    body: { areaName: "Savar", cityOrDistrict: "Dhaka", description: "Test area" },
  };
  const res = createResponse();

  await handler(req, res, () => {});

  assert.equal(res.statusCode, 409);
  assert.match(res.body.message, /already exists/i);
});
