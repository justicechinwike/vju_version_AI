function safeProviderCode(value) {
  return typeof value === "string" && /^[a-z0-9_-]{1,64}$/i.test(value)
    ? value.toLowerCase()
    : undefined;
}

exports.fromResponse = (status, payload, feature) => {
  const providerError = payload?.error || {};
  const code = safeProviderCode(providerError.code);
  const type = safeProviderCode(providerError.type);
  const prefix = feature === "voice" ? "Voice chat" : "AI chat";

  if (status === 401) {
    return {
      statusCode: 502,
      code,
      type,
      message: "OpenAI rejected the API key. Verify that it is active and belongs to the intended project."
    };
  }

  if (status === 403) {
    return {
      statusCode: 502,
      code,
      type,
      message: "OpenAI denied access. Check project permissions and access to the selected model or Live API."
    };
  }

  if (status === 429) {
    const insufficientQuota = code === "insufficient_quota" || type === "insufficient_quota";
    const rateLimited = code === "rate_limit_exceeded" || type === "rate_limit_exceeded";
    return {
      statusCode: 429,
      code,
      type,
      message: insufficientQuota
        ? "The OpenAI project has insufficient quota. Check API billing, available credits, and project usage limits."
        : rateLimited
          ? "The OpenAI rate limit was reached. Wait briefly and try again."
          : "OpenAI rejected the request due to a rate limit or unavailable quota. Check API billing and project usage limits, then try again."
    };
  }

  if (status === 400 || status === 404) {
    return {
      statusCode: 502,
      code,
      type,
      message: "OpenAI rejected the request. Check that the configured model is available to this project and that the request is valid."
    };
  }

  return {
    statusCode: 502,
    code,
    type,
    message: `${prefix} could not be processed by OpenAI. Please try again later.`
  };
};
