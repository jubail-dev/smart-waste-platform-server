import test from "node:test";
import assert from "node:assert/strict";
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
