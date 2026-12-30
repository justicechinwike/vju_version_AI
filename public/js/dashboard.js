// Update the command-center clock.
function updateClock() {
  const now = new Date();
  document.getElementById("clock").textContent = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });
  document.getElementById("date").textContent = now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// Initialize the clock and refresh it every second.
updateClock();
setInterval(updateClock, 1000);

// Provide native tooltips and accessible names for dashboard controls.
document.querySelectorAll("a[href], button").forEach((element) => {
  const visibleLabel = element.textContent.replace(/\s+/g, " ").trim();
  const label = element.dataset.title || element.getAttribute("aria-label") || visibleLabel || "Dashboard action";
  if (!element.hasAttribute("title")) element.title = label;
  if (!element.hasAttribute("aria-label") && /^[+▦♚⚙⌕◉]+$/.test(visibleLabel)) {
    element.setAttribute("aria-label", label);
  }
});

// The dashboard voice-chat shortcut opens the interactive chat.
document.getElementById("talkButton").addEventListener("click", () => {
  window.location.assign("/screen-assistant");
});

document.getElementById("micButton").addEventListener("click", () => {
  window.location.assign("/screen-assistant");
});

// Load account and dashboard summary data.
fetch("/api/dashboard")
  .then((response) => response.ok ? response.json() : Promise.reject(new Error("Dashboard unavailable")))
  .then((data) => {
    document.getElementById("userName").textContent = data.user.fullName || "Operator";
  })
  .catch(() => {
    document.getElementById("userName").textContent = "Operator";
  });
