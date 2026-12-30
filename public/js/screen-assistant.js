let screenStream = null;
let screenSessionId = null;
let peerConnection = null;
let microphoneStream = null;
let liveEvents = null;
let videoSender = null;
let closeTimer = null;
let voiceReady = false;
let stoppingScreen = false;

const shareButton = document.getElementById("shareScreenButton");
const stopShareButton = document.getElementById("stopShareButton");
const startVoiceButton = document.getElementById("startVoiceButton");
const stopVoiceButton = document.getElementById("stopVoiceButton");
const screenPreview = document.getElementById("screenPreview");
const previewPlaceholder = document.getElementById("previewPlaceholder");
const sessionStatus = document.getElementById("sessionStatus");
const voiceStatus = document.getElementById("voiceStatus");
const message = document.getElementById("message");

async function requestJson(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error(`The server returned an unexpected response (HTTP ${response.status}).`);
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

function setVoiceStatus(text) {
  voiceStatus.textContent = text;
}

async function shareScreen() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    message.textContent = "Screen sharing is not supported in this browser. Use a recent browser over HTTPS or localhost.";
    return;
  }

  shareButton.disabled = true;
  message.textContent = "Choose an app window, browser tab, or screen in the browser picker.";
  let stream;
  let createdSessionId = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 15, max: 30 } },
      audio: false
    });
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack) throw new Error("The browser did not provide a video track.");

    const captureSource = videoTrack.getSettings().displaySurface || "window";
    const data = await requestJson("/api/screen/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captureSource })
    });
    createdSessionId = data.session.id;

    if (videoSender) await videoSender.replaceTrack(videoTrack);
    screenStream = stream;
    screenSessionId = createdSessionId;
    screenPreview.srcObject = screenStream;
    screenPreview.hidden = false;
    previewPlaceholder.hidden = true;
    sessionStatus.textContent = "Sharing selected app or screen";
    shareButton.disabled = true;
    stopShareButton.disabled = false;
    message.textContent = "Your selected app or screen is shared with this page. Start voice chat to discuss it with VJUTECH.";

    videoTrack.addEventListener("ended", () => {
      void stopScreenSharing();
    }, { once: true });
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    if (createdSessionId) {
      try {
        await requestJson(`/api/screen/sessions/${createdSessionId}/stop`, { method: "POST" });
      } catch (finalizeError) {
        console.error("Could not finalize the failed screen-share setup:", finalizeError.message);
      }
    }
    if (error.name === "NotAllowedError" || error.name === "AbortError") {
      message.textContent = "Screen sharing was cancelled or permission was not granted.";
    } else {
      message.textContent = error.message;
    }
    shareButton.disabled = false;
  }
}

async function stopScreenSharing() {
  if (!screenStream || stoppingScreen) return;
  stoppingScreen = true;
  const stream = screenStream;
  const sessionId = screenSessionId;
  screenStream = null;
  screenSessionId = null;

  try {
    if (videoSender) await videoSender.replaceTrack(null);
  } catch (error) {
    console.error("Could not detach the shared screen from voice chat:", error.message);
  }
  stream.getTracks().forEach((track) => track.stop());
  screenPreview.srcObject = null;
  screenPreview.hidden = true;
  previewPlaceholder.hidden = false;
  sessionStatus.textContent = voiceReady ? "Voice chat active · screen not shared" : "Idle";
  shareButton.disabled = false;
  stopShareButton.disabled = true;

  if (sessionId) {
    try {
      await requestJson(`/api/screen/sessions/${sessionId}/stop`, { method: "POST" });
      message.textContent = "Screen sharing stopped.";
    } catch (error) {
      message.textContent = `Screen sharing stopped locally, but the session could not be finalized: ${error.message}`;
    }
  }
  stoppingScreen = false;
}

function cleanupVoice() {
  clearTimeout(closeTimer);
  closeTimer = null;
  voiceReady = false;
  const events = liveEvents;
  liveEvents = null;
  events?.close();
  peerConnection?.close();
  peerConnection = null;
  videoSender = null;
  microphoneStream?.getTracks().forEach((track) => track.stop());
  microphoneStream = null;
  document.getElementById("remoteAudio").srcObject = null;
  startVoiceButton.disabled = false;
  stopVoiceButton.disabled = true;
  if (screenStream) {
    sessionStatus.textContent = "Sharing selected app or screen";
  } else {
    sessionStatus.textContent = "Idle";
    shareButton.disabled = false;
  }
}

function waitForIceGathering(connection) {
  if (connection.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      connection.removeEventListener("icegatheringstatechange", onStateChange);
      reject(new Error("Timed out while preparing the secure voice connection."));
    }, 10000);

    function onStateChange() {
      if (connection.iceGatheringState !== "complete") return;
      clearTimeout(timeout);
      connection.removeEventListener("icegatheringstatechange", onStateChange);
      resolve();
    }

    connection.addEventListener("icegatheringstatechange", onStateChange);
    onStateChange();
  });
}

async function startVoiceChat() {
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
    setVoiceStatus("Voice chat is not supported in this browser. Use a recent browser over HTTPS or localhost.");
    return;
  }

  startVoiceButton.disabled = true;
  setVoiceStatus("Requesting microphone permission…");

  try {
    const connection = new RTCPeerConnection();
    peerConnection = connection;
    connection.addEventListener("track", (event) => {
      const remoteAudio = document.getElementById("remoteAudio");
      remoteAudio.srcObject = event.streams[0] || new MediaStream([event.track]);
      remoteAudio.play().catch(() => {
        setVoiceStatus("Connected. Use the audio controls if playback does not start.");
      });
    });
    connection.addEventListener("connectionstatechange", () => {
      if (connection.connectionState === "failed") {
        setVoiceStatus("Voice connection was lost. Please reconnect.");
        cleanupVoice();
      }
    });

    microphoneStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    microphoneStream.getAudioTracks().forEach((track) => connection.addTrack(track, microphoneStream));

    videoSender = connection.addTransceiver("video", { direction: "sendonly" }).sender;
    const sharedVideo = screenStream?.getVideoTracks()[0];
    if (sharedVideo) await videoSender.replaceTrack(sharedVideo);

    liveEvents = connection.createDataChannel("oai-events");
    liveEvents.addEventListener("message", (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (payload.type === "session.started") {
        voiceReady = true;
        stopVoiceButton.disabled = false;
        sessionStatus.textContent = screenStream ? "Voice chat active · screen shared" : "Voice chat active";
        setVoiceStatus("Connected. Speak naturally; VJUTECH will reply aloud.");
      } else if (payload.type === "session.closed") {
        cleanupVoice();
        setVoiceStatus("Voice chat ended.");
      }
    });
    liveEvents.addEventListener("close", () => {
      if (peerConnection === connection && voiceReady) {
        cleanupVoice();
        setVoiceStatus("Voice connection closed.");
      }
    });

    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    await waitForIceGathering(connection);
    const sdp = connection.localDescription?.sdp;
    if (!sdp) throw new Error("The browser did not create a WebRTC offer.");

    setVoiceStatus("Connecting to the voice service…");
    const session = await requestJson("/api/voice/live-sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sdp })
    });
    await connection.setRemoteDescription({ type: "answer", sdp: session.transport.sdp });
    sessionStatus.textContent = "Connecting voice chat…";
  } catch (error) {
    cleanupVoice();
    setVoiceStatus(error.message);
  }
}

shareButton.addEventListener("click", shareScreen);
stopShareButton.addEventListener("click", stopScreenSharing);
startVoiceButton.addEventListener("click", startVoiceChat);

stopVoiceButton.addEventListener("click", () => {
  if (!voiceReady || liveEvents?.readyState !== "open") {
    cleanupVoice();
    setVoiceStatus("Voice chat ended.");
    return;
  }
  stopVoiceButton.disabled = true;
  setVoiceStatus("Ending voice chat…");
  liveEvents.send(JSON.stringify({ type: "session.close" }));
  closeTimer = setTimeout(() => {
    cleanupVoice();
    setVoiceStatus("Voice chat closed.");
  }, 15000);
});

window.addEventListener("pagehide", () => {
  cleanupVoice();
  screenStream?.getTracks().forEach((track) => track.stop());
  if (screenSessionId) {
    navigator.sendBeacon(`/api/screen/sessions/${screenSessionId}/stop`);
  }
});

async function checkVoiceAvailability() {
  setVoiceStatus("Checking voice service configuration…");
  try {
    const data = await requestJson("/api/voice/status");
    startVoiceButton.disabled = !data.configured;
    setVoiceStatus(data.configured
      ? "Voice chat is ready. Start it, then choose an app to share or talk without screen sharing."
      : "Voice chat is not configured. Set OPENAI_API_KEY on the server and restart the app.");
  } catch (error) {
    startVoiceButton.disabled = true;
    setVoiceStatus(error.message);
  }
}

checkVoiceAvailability();
