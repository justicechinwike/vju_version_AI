const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";
const SYSTEM_PROMPT = "You are VJUTECH, an educational market-analysis assistant. Explain chart concepts, indicators, timeframes, and recognized market terminology clearly. Do not provide personalized financial advice, live buy or sell instructions, or claims of guaranteed returns. State uncertainty and limitations when relevant.";
const MAX_CONTEXT_MESSAGES = 20;
const openAIProviderError = require("./OpenAIProviderError");

function serviceError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

exports.generateAssistantResponse = async (messages) => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw serviceError("AI chat is not configured. Set OPENAI_API_KEY and restart the server.", 503);
  }

  const context = messages
    .filter((message) =>
      ["user", "assistant"].includes(message.role) &&
      typeof message.content === "string" &&
      message.content.trim()
    )
    .slice(-MAX_CONTEXT_MESSAGES)
    .map(({ role, content }) => ({ role, content: content.slice(0, 4000) }));

  let response;
  try {
    response = await fetch(OPENAI_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...context],
        max_completion_tokens: 500
      }),
      signal: AbortSignal.timeout(30000)
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw serviceError("The AI service took too long to respond. Please try again.", 504);
    }
    console.error("AI provider request failed:", error.message);
    throw serviceError("The AI service is temporarily unreachable. Please try again.", 502);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw serviceError("The AI service returned an invalid response. Please try again.", 502);
  }

  if (!response.ok) {
    const providerError = openAIProviderError.fromResponse(response.status, payload, "chat");
    console.error("OpenAI chat request rejected:", {
      status: response.status,
      code: providerError.code,
      type: providerError.type
    });
    throw serviceError(providerError.message, providerError.statusCode);
  }

  const answer = payload.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || !answer.trim()) {
    throw serviceError("The AI service returned an empty response. Please try again.", 502);
  }

  return answer.trim();
};
