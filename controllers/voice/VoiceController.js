// Load the PostgreSQL pool.
const db = require("../../database/connect");
const { createHmac } = require("node:crypto");
const openAIProviderError = require("../../services/OpenAIProviderError");

const LIVE_SESSION_URL = "https://api.openai.com/v1/live/sessions";
const LIVE_SESSION_INSTRUCTIONS = "You are VJUTECH, an educational voice assistant. Answer clearly and concisely about the user's question and any app or screen they explicitly chose to share. Be honest about uncertainty and visual limitations. Do not provide personalized financial advice, live buy or sell instructions, or promises of returns.";
const LIVE_SESSION_LIMIT = 5;
const LIVE_SESSION_WINDOW_MS = 60 * 1000;
const liveSessionRequests = new Map();

function respond(res, status, body) {
  res.set("Cache-Control", "private, no-store");
  return res.status(status).json(body);
}

// Report whether the server can start voice sessions without revealing credentials.
exports.status = (req, res) => {
  return respond(res, 200, { configured: Boolean(process.env.OPENAI_API_KEY) });
};

// Create an authenticated, short-lived live WebRTC session without exposing the API key.
exports.createLiveSession = async (req, res) => {
  const origin = req.get("origin");
  const host = req.get("host");
  if (!origin || !host) return respond(res, 403, { error: "A same-origin browser request is required." });

  let originHost;
  try {
    const parsedOrigin = new URL(origin);
    if (!["http:", "https:"].includes(parsedOrigin.protocol)) {
      return respond(res, 403, { error: "A same-origin browser request is required." });
    }
    originHost = parsedOrigin.host.toLowerCase();
  } catch {
    return respond(res, 403, { error: "A same-origin browser request is required." });
  }
  if (originHost !== host.toLowerCase()) {
    return respond(res, 403, { error: "A same-origin browser request is required." });
  }

  const sdp = req.body?.sdp;
  if (typeof sdp !== "string" || !sdp.trim()) {
    return respond(res, 400, { error: "A WebRTC offer is required." });
  }
  if (Buffer.byteLength(sdp, "utf8") > 64 * 1024) {
    return respond(res, 413, { error: "The WebRTC offer is too large." });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return respond(res, 503, { error: "Voice chat is not configured. Set OPENAI_API_KEY on the server and restart the app." });
  }

  const now = Date.now();
  for (const [userId, timestamps] of liveSessionRequests) {
    const recent = timestamps.filter((timestamp) => now - timestamp < LIVE_SESSION_WINDOW_MS);
    if (recent.length) liveSessionRequests.set(userId, recent);
    else liveSessionRequests.delete(userId);
  }
  const userId = String(req.session.user.id);
  const userRequests = liveSessionRequests.get(userId) || [];
  if (userRequests.length >= LIVE_SESSION_LIMIT) {
    res.set("Retry-After", String(Math.ceil((userRequests[0] + LIVE_SESSION_WINDOW_MS - now) / 1000)));
    return respond(res, 429, { error: "Too many voice sessions were started recently. Please wait a minute and try again." });
  }
  userRequests.push(now);
  liveSessionRequests.set(userId, userRequests);

  const safetySecret = process.env.SESSION_SECRET || "development-session-secret-change-me";
  const safetyIdentifier = createHmac("sha256", safetySecret)
    .update(String(req.session.user.id))
    .digest("hex");

  let providerResponse;
  try {
    providerResponse = await fetch(LIVE_SESSION_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": safetyIdentifier
      },
      body: JSON.stringify({
        session: {
          model: process.env.OPENAI_LIVE_MODEL || "gpt-live-1.2",
          instructions: LIVE_SESSION_INSTRUCTIONS
        },
        transport: { type: "webrtc", sdp }
      }),
      signal: AbortSignal.timeout(30000)
    });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return respond(res, 504, { error: "Voice connection timed out. Please try again." });
    }
    console.error("OpenAI live-session request failed:", error.message);
    return respond(res, 502, { error: "Voice service is temporarily unreachable." });
  }

  let session;
  try {
    session = await providerResponse.json();
  } catch {
    return respond(res, 502, { error: "Voice service returned an invalid session response." });
  }

  if (!providerResponse.ok) {
    const providerError = openAIProviderError.fromResponse(providerResponse.status, session, "voice");
    console.error("OpenAI live-session request rejected:", {
      status: providerResponse.status,
      code: providerError.code,
      type: providerError.type
    });
    if (providerResponse.status === 429) {
      const retryAfter = providerResponse.headers.get("retry-after");
      if (retryAfter && /^\d+$/.test(retryAfter)) res.set("Retry-After", retryAfter);
    }
    return respond(res, providerError.statusCode, { error: providerError.message });
  }
  if (typeof session.transport?.sdp !== "string" || !session.transport.sdp.trim()) {
    return respond(res, 502, { error: "Voice service returned an incomplete session response." });
  }

  return respond(res, 201, session);
};

// Retrieve the user's voice preferences.
exports.get = async (req, res) => {
  try {
    const result = await db.query("SELECT * FROM voice_preferences WHERE user_id=$1", [req.session.user.id]);
    return res.json({ preferences: result.rows[0] || {
      voice_activation: true,
      voice_response: true,
      language: "en",
      playback_volume: 70
    } });
  } catch (error) {
    return res.status(500).json({ error: "Unable to load voice preferences." });
  }
};

// Create or update voice preferences.
exports.update = async (req, res) => {
  try {
    const volume = Math.max(0, Math.min(100, Number(req.body.playbackVolume || 70)));
    const result = await db.query(
      `INSERT INTO voice_preferences
       (user_id,voice_activation,voice_response,language,voice_name,playback_volume)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id)
       DO UPDATE SET voice_activation=$2, voice_response=$3, language=$4,
       voice_name=$5, playback_volume=$6
       RETURNING *`,
      [req.session.user.id, Boolean(req.body.voiceActivation),
       Boolean(req.body.voiceResponse), req.body.language || "en",
       req.body.voiceName || null, volume]
    );
    return res.json({ preferences: result.rows[0] });
  } catch (error) {
    return res.status(500).json({ error: "Unable to update voice preferences." });
  }
};
