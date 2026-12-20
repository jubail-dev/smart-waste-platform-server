import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyRole from "../middlewares/verifyRole.js";

const createResponse = () => {
  const response = {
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
  };

  return response;
};

test("verifyToken rejects a request without an Authorization header", async () => {
  const req = { headers: {} };
  const res = createResponse();
  let nextCalled = false;

  await verifyToken(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /Bearer token/i);
  assert.equal(nextCalled, false);
});

test("verifyToken rejects a malformed Authorization header", async () => {
  const req = { headers: { authorization: "Basic invalid-token" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyToken(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /Bearer token/i);
  assert.equal(nextCalled, false);
});

test("verifyRole rejects a request without a verified user ID", async () => {
  const req = {};
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("ADMIN")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /user ID/i);
  assert.equal(nextCalled, false);
});

test("verifyRole allows an Admin to access Admin-only routes", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => ({ role: "ADMIN", isActive: true }),
  }));

  const req = { user: { id: "admin-test-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("ADMIN")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "ADMIN");
  assert.equal(res.statusCode, null);
});

test("verifyRole blocks a Customer from Admin-only routes", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => ({ role: "CUSTOMER", isActive: true }),
  }));

  const req = { user: { id: "customer-test-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("ADMIN")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /permission/i);
  assert.equal(nextCalled, false);
});

test("verifyRole blocks an Operator from Admin-only routes", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => ({ role: "OPERATOR", isActive: true }),
  }));

  const req = { user: { id: "operator-test-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("ADMIN")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /permission/i);
  assert.equal(nextCalled, false);
});

test("verifyRole blocks a Customer from Operator-only routes", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => ({ role: "CUSTOMER", isActive: true }),
  }));

  const req = { user: { id: "customer-test-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("OPERATOR")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /permission/i);
  assert.equal(nextCalled, false);
});

test("verifyRole allows an Operator to access Operator-only routes", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => ({ role: "OPERATOR", isActive: true }),
  }));

  const req = { user: { id: "operator-test-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("OPERATOR")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.user.role, "OPERATOR");
  assert.equal(res.statusCode, null);
});

test("verifyRole blocks an Admin from Operator-only routes", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => ({ role: "ADMIN", isActive: true }),
  }));

  const req = { user: { id: "admin-test-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("OPERATOR")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /permission/i);
  assert.equal(nextCalled, false);
});

test("verifyRole blocks a deactivated account", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => ({ role: "ADMIN", isActive: false }),
  }));

  const req = { user: { id: "inactive-admin-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("ADMIN")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /deactivated/i);
  assert.equal(nextCalled, false);
});

test("verifyRole rejects a verified token when its user account no longer exists", async (t) => {
  t.mock.method(mongoose.connection, "collection", () => ({
    findOne: async () => null,
  }));

  const req = { user: { id: "deleted-user-id" } };
  const res = createResponse();
  let nextCalled = false;

  await verifyRole("CUSTOMER")(req, res, () => {
    nextCalled = true;
  });

  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /account not found/i);
  assert.equal(nextCalled, false);
});
