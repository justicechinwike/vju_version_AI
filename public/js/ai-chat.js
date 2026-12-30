// Store the active conversation identifier.
let activeConversationId = null;

// Add a message to the visible chat.
function appendMessage(role, content) {
  const article = document.createElement("article");
  article.className = role;
  article.textContent = content;
  document.getElementById("messages").appendChild(article);
  article.scrollIntoView({ behavior: "smooth" });
  return article;
}

// Parse API responses consistently and explain unexpected HTML responses.
async function readJsonResponse(response) {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new Error(`Chat service returned an unexpected response (HTTP ${response.status}). Reload the page and try again.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("Chat service returned invalid data. Please try again.");
  }
}

// Make API errors visible to the user instead of silently abandoning the action.
async function requestJson(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Could not reach the chat service. Check your connection and try again.");
  }
  const data = await readJsonResponse(response);
  if (!response.ok) throw new Error(data.error || "Chat request failed.");
  return data;
}

// Load existing conversations.
async function loadConversations() {
  const list = document.getElementById("conversationList");
  try {
    const data = await requestJson("/api/chat/conversations");
    list.textContent = "";
    data.conversations.forEach((conversation) => {
      const item = document.createElement("button");
      item.className = "conversation-item";
      item.type = "button";
      item.textContent = conversation.title;
      item.title = `Open conversation: ${conversation.title}`;
      item.addEventListener("click", () => openConversation(conversation.id));
      list.appendChild(item);
    });
  } catch (error) {
    list.textContent = error.message;
  }
}

// Open an existing conversation.
async function openConversation(id) {
  try {
    const data = await requestJson(`/api/chat/conversations/${id}`);
    activeConversationId = id;
    document.getElementById("conversationTitle").textContent = data.conversation.title;
    document.getElementById("messages").textContent = "";
    (data.conversation.messages || []).forEach((message) => {
      if (["assistant", "user"].includes(message.role)) {
        appendMessage(message.role, message.content);
      }
    });
  } catch (error) {
    appendMessage("assistant", error.message);
  }
}

// Create a new conversation.
async function createConversation() {
  const data = await requestJson("/api/chat/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Educational analysis" })
  });
  activeConversationId = data.conversation.id;
  document.getElementById("conversationTitle").textContent = data.conversation.title;
  document.getElementById("messages").textContent = "";
  appendMessage("assistant", "How can I help explain the selected chart information?");
  await loadConversations();
}

document.getElementById("newChat").addEventListener("click", async () => {
  try {
    await createConversation();
  } catch (error) {
    appendMessage("assistant", error.message);
  }
});

// Send a chat message.
document.getElementById("chatForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.getElementById("chatInput");
  const sendButton = event.currentTarget.querySelector('button[type="submit"]');
  const text = input.value.trim();
  if (!text || sendButton.disabled) return;

  sendButton.disabled = true;
  try {
    if (!activeConversationId) await createConversation();
    appendMessage("user", text);
    input.value = "";
    const pending = appendMessage("assistant", "Thinking...");
    pending.setAttribute("aria-live", "polite");
    const data = await requestJson(`/api/chat/conversations/${activeConversationId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text })
    });
    pending.textContent = data.message;
    await loadConversations();
  } catch (error) {
    appendMessage("assistant", error.message);
  } finally {
    sendButton.disabled = false;
    input.focus();
  }
});

// Initialize conversation list.
loadConversations();
