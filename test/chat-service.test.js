const test = require("node:test");
const assert = require("node:assert/strict");
const chatService = require("../services/ChatService");

test("AI chat reports missing provider configuration clearly", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
  });

  await assert.rejects(
    chatService.generateAssistantResponse([{ role: "user", content: "Explain RSI." }]),
    { message: "AI chat is not configured. Set OPENAI_API_KEY and restart the server.", statusCode: 503 }
  );
});

test("AI chat sends conversation context and returns the provider answer", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalModel = process.env.OPENAI_MODEL;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key";
  process.env.OPENAI_MODEL = "test-model";
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: "RSI measures momentum." } }] })
    };
  };
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = originalModel;
    global.fetch = originalFetch;
  });

  const answer = await chatService.generateAssistantResponse([
    { role: "user", content: "What is RSI?" },
    { role: "assistant", content: "It is an indicator." },
    { role: "user", content: "What does it measure?" }
  ]);

  const body = JSON.parse(request.options.body);
  assert.equal(answer, "RSI measures momentum.");
  assert.equal(request.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(request.options.headers.Authorization, "Bearer test-key");
  assert.equal(body.model, "test-model");
  assert.deepEqual(body.messages.slice(-3).map(({ role }) => role), ["user", "assistant", "user"]);
});

test("AI chat surfaces provider failures without leaking provider details", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key";
  global.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: "sensitive provider detail" } })
  });
  t.after(() => {
    if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalKey;
    global.fetch = originalFetch;
  });

  await assert.rejects(
    chatService.generateAssistantResponse([{ role: "user", content: "Hello" }]),
    (error) => error.statusCode === 502 && !error.message.includes("sensitive provider detail")
  );
});

test("AI chat explains when the provider project has run out of quota", async (t) => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key";
  global.fetch = async () => ({
    ok: false,
    status: 429,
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

  await assert.rejects(
    chatService.generateAssistantResponse([{ role: "user", content: "Hello" }]),
    (error) => error.statusCode === 429 &&
      /billing, available credits, and project usage limits/.test(error.message) &&
      !error.message.includes("provider detail")
  );
});
