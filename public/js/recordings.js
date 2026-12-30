let recorder = null;
let displayStream = null;
let recordingChunks = [];
let activeRecordingId = null;
let finalizing = false;

const startButton = document.getElementById("start");
const stopButton = document.getElementById("stop");
const statusMessage = document.getElementById("recordingStatus");

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error(`The server returned an unexpected response (HTTP ${response.status}).`);
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The recording request failed.");
  return data;
}

function showStatus(text) {
  statusMessage.textContent = text;
}

async function loadRecordings() {
  const grid = document.getElementById("recordingGrid");
  try {
    const data = await requestJson("/api/recordings");
    grid.textContent = "";
    data.recordings.forEach((recording) => {
      const card = document.createElement("article");
      card.className = "card";

      const title = document.createElement("h2");
      title.textContent = recording.name;
      const details = document.createElement("p");
      details.textContent = `${recording.mode} · ${recording.resolution} · ${recording.frame_rate} FPS · ${recording.status} · ${recording.duration_seconds}s`;
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "delete";
      removeButton.dataset.id = recording.id;
      removeButton.textContent = "Delete record";
      removeButton.title = `Delete recording record: ${recording.name}`;
      removeButton.addEventListener("click", async () => {
        if (!confirm("Delete this recording record? The downloaded video file is not affected.")) return;
        try {
          await requestJson(`/api/recordings/${recording.id}`, { method: "DELETE" });
          await loadRecordings();
        } catch (error) {
          showStatus(error.message);
        }
      });

      card.append(title, details, removeButton);
      grid.appendChild(card);
    });
  } catch (error) {
    grid.textContent = error.message;
  }
}

function stopDisplayTracks() {
  displayStream?.getTracks().forEach((track) => track.stop());
  displayStream = null;
}

function supportedRecordingOptions() {
  const types = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  const mimeType = types.find((type) => MediaRecorder.isTypeSupported(type));
  return mimeType ? { mimeType } : undefined;
}

async function startRecording() {
  if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
    showStatus("Screen recording is not supported in this browser. Use a recent browser over HTTPS or localhost.");
    return;
  }

  startButton.disabled = true;
  showStatus("Choose an app window, browser tab, or screen in the browser picker.");
  let createdRecordingId = null;
  try {
    const resolution = document.getElementById("resolution").value;
    const captureSize = resolution === "1080p"
      ? { width: 1920, height: 1080 }
      : { width: 1280, height: 720 };
    displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: Number(document.getElementById("frameRate").value) },
        width: { ideal: captureSize.width },
        height: { ideal: captureSize.height }
      },
      audio: document.getElementById("includeAudio").checked
    });

    const mode = displayStream.getVideoTracks()[0]?.getSettings().displaySurface ||
      "window";
    const name = `Screen recording ${new Date().toLocaleString()}`;
    const data = await requestJson("/api/recordings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        mode,
        resolution,
        frameRate: Number(document.getElementById("frameRate").value),
        audioConfig: { enabled: displayStream.getAudioTracks().length > 0 }
      })
    });

    activeRecordingId = data.recording.id;
    createdRecordingId = data.recording.id;
    recordingChunks = [];
    recorder = new MediaRecorder(displayStream, supportedRecordingOptions());
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) recordingChunks.push(event.data);
    });
    recorder.addEventListener("stop", finalizeRecording, { once: true });
    displayStream.getVideoTracks()[0].addEventListener("ended", stopRecording, { once: true });
    recorder.start(1000);
    stopButton.disabled = false;
    showStatus("Recording the selected app or screen. Select Stop when finished; the video will download to this device.");
  } catch (error) {
    stopDisplayTracks();
    if (createdRecordingId) {
      try {
        await requestJson(`/api/recordings/${createdRecordingId}/stop`, { method: "POST" });
      } catch (finalizeError) {
        console.error("Could not finalize the failed recording setup:", finalizeError.message);
      }
    }
    activeRecordingId = null;
    startButton.disabled = false;
    if (error.name === "NotAllowedError" || error.name === "AbortError") {
      showStatus("Recording was cancelled or screen-sharing permission was not granted.");
    } else {
      showStatus(error.message);
    }
  }
}

function stopRecording() {
  if (!recorder || recorder.state === "inactive" || finalizing) return;
  stopButton.disabled = true;
  showStatus("Finishing the recording and preparing the download…");
  recorder.stop();
}

async function finalizeRecording() {
  if (finalizing) return;
  finalizing = true;
  const completedRecorder = recorder;
  const completedId = activeRecordingId;
  const blob = new Blob(recordingChunks, { type: completedRecorder?.mimeType || "video/webm" });
  recordingChunks = [];
  recorder = null;
  activeRecordingId = null;
  stopDisplayTracks();
  startButton.disabled = false;
  stopButton.disabled = true;

  if (blob.size) {
    const downloadUrl = URL.createObjectURL(blob);
    const download = document.createElement("a");
    const filename = `vju-screen-recording-${new Date().toISOString().replace(/[:.]/g, "-")}.webm`;
    download.href = downloadUrl;
    download.download = filename;
    download.title = "Download the completed screen recording";
    document.body.appendChild(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000);
  }

  let finalizationError = "";
  if (completedId) {
    try {
      await requestJson(`/api/recordings/${completedId}/stop`, { method: "POST" });
    } catch (error) {
      finalizationError = ` The video was downloaded, but its library record could not be finalized: ${error.message}`;
    }
  }

  await loadRecordings();
  showStatus(blob.size
    ? `Recording downloaded to this device.${finalizationError}`
    : `No video data was captured.${finalizationError}`);
  finalizing = false;
}

startButton.addEventListener("click", startRecording);
stopButton.addEventListener("click", stopRecording);
window.addEventListener("beforeunload", (event) => {
  if (!recorder || recorder.state === "inactive") return;
  event.preventDefault();
  event.returnValue = "";
});

loadRecordings();
