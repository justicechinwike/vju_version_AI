const test = require("node:test");
const assert = require("node:assert/strict");
const voiceController = require("../controllers/voice/VoiceController");

function createResponse() {
  return {
    headers: {},
    statusCode: null,
    body: null,
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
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

function createRequest({ origin = "http://localhost:3002", host = "localhost:3002", sdp = "v=0\r\n", userId = 42 } = {}) {
  const headers = { origin, host };
  return {
    body: { sdp },
    session: { user: { id: userId } },
    get(name) {
      return headers[name.toLowerCase()];
    }
  };
}

test("live voice session rejects a request from another origin", async () => {
  const response = createResponse();
  await voiceController.createLiveSession(createRequest({ origin: "https://attacker.example" }), response);
  assert.equal(response.statusCode, 403);
});

test("voice status reveals configuration readiness without exposing the API key", (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  });

  const response = createResponse();
  voiceController.status(null, response);
  assert.deepEqual(response.body, { configured: false });
  assert.equal(response.headers["Cache-Control"], "private, no-store");
});

test("live voice session gives a setup error when no API key is configured", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  });

  const response = createResponse();
  await voiceController.createLiveSession(createRequest(), response);
  assert.equal(response.statusCode, 503);
  assert.match(response.body.error, /OPENAI_API_KEY/);
});

test("live voice session forwards the WebRTC offer using only server-side credentials", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "server-test-key";
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      status: 201,
      json: async () => ({ session: { id: "live_test" }, transport: { type: "webrtc", sdp: "v=0\r\nanswer" } })
    };
  };
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    global.fetch = originalFetch;
  });

  const response = createResponse();
  await voiceController.createLiveSession(createRequest(), response);

  const payload = JSON.parse(request.options.body);
  assert.equal(request.url, "https://api.openai.com/v1/live/sessions");
  assert.equal(request.options.headers.Authorization, "Bearer server-test-key");
  assert.equal(payload.transport.sdp, "v=0\r\n");
  assert.equal(response.statusCode, 201);
  assert.equal(response.body.session.id, "live_test");
  assert.equal(response.headers["Cache-Control"], "private, no-store");
});

test("live voice session limits repeated session creation per user", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "server-test-key";
  global.fetch = async () => ({
    ok: true,
    status: 201,
    json: async () => ({ session: { id: "live_test" }, transport: { sdp: "v=0\r\nanswer" } })
  });
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    global.fetch = originalFetch;
  });

  const userId = `rate-limit-${Date.now()}`;
  const statuses = [];
  for (let count = 0; count < 6; count += 1) {
    const response = createResponse();
    await voiceController.createLiveSession(createRequest({ userId }), response);
    statuses.push(response.statusCode);
  }

  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
});

test("live voice session explains OpenAI quota errors without leaking provider details", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "server-test-key";
  global.fetch = async () => ({
    ok: false,
    status: 429,
    headers: { get: () => null },
    json: async () => ({
      error: {
        type: "insufficient_quota",
        code: "insufficient_quota",
        message: "provider detail that must not reach the client"
      }
    })
  });
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    global.fetch = originalFetch;
  });

  const response = createResponse();
  await voiceController.createLiveSession(createRequest({ userId: `quota-${Date.now()}` }), response);

  assert.equal(response.statusCode, 429);
  assert.match(response.body.error, /billing, available credits, and project usage limits/);
  assert.doesNotMatch(response.body.error, /provider detail/);
});
