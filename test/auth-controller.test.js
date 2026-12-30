const test = require("node:test");
const assert = require("node:assert/strict");
const authController = require("../controllers/auth/AuthController");

function createResponse() {
  return {
    statusCode: null,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test("login rejects an absent request body with a JSON validation error", async () => {
  const response = createResponse();
  await authController.login({ body: undefined }, response);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: "Email and password are required." });
});

test("registration rejects an absent request body with a JSON validation error", async () => {
  const response = createResponse();
  await authController.register({ body: undefined }, response);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.body, { error: "All required registration fields must be provided." });
});
