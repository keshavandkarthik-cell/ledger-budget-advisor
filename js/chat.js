// chat.js — the Insights tab. Conversation persists in localStorage as
// an array of { role: "user"|"model", text }, mirroring exactly the
// shape Gemini's API expects - so sending a message just means writing
// to that array and handing the whole thing to callGeminiChat.

import { readAll, writeAll, readSettings } from "./storage.js";
import { buildSummary } from "./analysis.js";
import { symbolFor } from "./currencies.js";
import { callGeminiChat } from "./gemini.js";
import { loadSection } from "./sections.js";

const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024; // per file
const MAX_TOTAL_ATTACHMENT_BYTES = 18 * 1024 * 1024; // combined, Gemini's inline request limit is ~20MB

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] || "");
    reader.onerror = () => reject(reader.error || new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export function initChat() {
  const chatMessagesEl = document.getElementById("chat-messages");
  const chatEmptyEl = document.getElementById("chat-empty");
  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const chatSendBtn = chatForm.querySelector("button");
  const chatClearBtn = document.getElementById("chat-clear-btn");
  const chatAttachBtn = document.getElementById("chat-attach-btn");
  const chatFileInput = document.getElementById("chat-file-input");
  const chatAttachmentsEl = document.getElementById("chat-attachments");

  // Attachments for the message currently being composed - never
  // persisted; only the model's resulting text (and whatever it logged)
  // survives past this turn. { name, mimeType, data (base64) }
  let pendingAttachments = [];

  function renderChatMessages() {
    const messages = readAll("chat");
    chatMessagesEl.querySelectorAll(".chat-bubble").forEach((el) => el.remove());
    chatEmptyEl.hidden = messages.length > 0;
    chatClearBtn.hidden = messages.length === 0;

    for (const m of messages) {
      const bubble = document.createElement("div");
      bubble.className = `chat-bubble ${m.role}`;
      bubble.textContent = m.text;
      chatMessagesEl.appendChild(bubble);
    }
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function addPendingBubble() {
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble model pending";
    bubble.textContent = "Thinking…";
    chatMessagesEl.appendChild(bubble);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    return bubble;
  }

  function addErrorBubble(message) {
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble error";
    bubble.textContent = message;
    chatMessagesEl.appendChild(bubble);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  // Deliberately code-generated, not AI-authored: the model's own prose
  // can get the arithmetic wrong even when told the numbers are already
  // updated (observed re-adding a just-logged amount to an already-current
  // total). This bubble is computed straight from buildSummary, so
  // whatever the model's reply says, the real totals are shown too.
  function addLoggedBubble(spendingChanges, summary, currencySymbol) {
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble logged";
    const lines = spendingChanges
      .map((tx) => {
        const prefix = tx.type === "updated" ? "(updated) " : "";
        return `${prefix}${tx.category} — ${currencySymbol}${tx.amount}${tx.note ? ` (${tx.note})` : ""}`;
      })
      .join("\n");
    bubble.textContent =
      `✓ Spending updated:\n${lines}\n\n` +
      `Total spending this month: ${currencySymbol}${summary.totalSpendingThisMonth} · ` +
      `Leftover: ${currencySymbol}${summary.leftoverAfterSpending}`;
    chatMessagesEl.appendChild(bubble);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function renderAttachmentChips() {
    chatAttachmentsEl.innerHTML = "";
    chatAttachmentsEl.hidden = pendingAttachments.length === 0;

    pendingAttachments.forEach((att, i) => {
      const chip = document.createElement("div");
      chip.className = "chat-attachment-chip";

      const label = document.createElement("span");
      label.textContent = att.name;
      chip.appendChild(label);

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        pendingAttachments.splice(i, 1);
        renderAttachmentChips();
      });
      chip.appendChild(remove);

      chatAttachmentsEl.appendChild(chip);
    });
  }

  chatAttachBtn.addEventListener("click", () => chatFileInput.click());

  chatFileInput.addEventListener("change", async () => {
    const files = Array.from(chatFileInput.files || []);
    chatFileInput.value = "";

    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        addErrorBubble(`"${file.name}" is too large (max 8MB per file).`);
        continue;
      }
      const currentTotal = pendingAttachments.reduce((sum, a) => sum + a.data.length * 0.75, 0);
      if (currentTotal + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
        addErrorBubble("That's too much attached at once - send what you have, then attach the rest.");
        break;
      }
      try {
        const data = await readFileAsBase64(file);
        pendingAttachments.push({ name: file.name, mimeType: file.type, data });
      } catch (err) {
        addErrorBubble(`Couldn't read "${file.name}": ${err.message}`);
      }
    }

    renderAttachmentChips();
  });

  async function sendChatMessage(text) {
    const trimmed = text.trim();
    const attachments = pendingAttachments;
    if (!trimmed && attachments.length === 0) return;

    const settings = readSettings();
    if (!settings.geminiApiKey) {
      renderChatMessages();
      addErrorBubble("No Gemini API key set. Add one in the Account tab.");
      return;
    }

    // The attached files themselves aren't persisted (localStorage isn't
    // the place for that much binary data) - note their names in the
    // stored text so the conversation still reads sensibly on reload.
    const attachmentNote = attachments.length
      ? `[Attached: ${attachments.map((a) => a.name).join(", ")}]${trimmed ? " " : ""}`
      : "";
    const displayText = `${attachmentNote}${trimmed}`;

    const messages = readAll("chat");
    messages.push({ role: "user", text: displayText });
    writeAll("chat", messages);
    renderChatMessages();

    chatInput.value = "";
    pendingAttachments = [];
    renderAttachmentChips();
    chatInput.disabled = true;
    chatSendBtn.disabled = true;
    chatAttachBtn.disabled = true;
    addPendingBubble();

    try {
      const summary = buildSummary({
        income: readAll("income"),
        emis: readAll("emis"),
        bills: readAll("bills"),
        spending: readAll("spending"),
      });
      const currencySymbol = symbolFor(settings.currency);

      const { text: reply, spendingChanges, summary: finalSummary } = await callGeminiChat(
        messages,
        summary,
        currencySymbol,
        settings.geminiApiKey,
        attachments
      );

      const updated = readAll("chat");
      updated.push({ role: "model", text: reply });
      writeAll("chat", updated);
      renderChatMessages();

      if (spendingChanges.length > 0) {
        addLoggedBubble(spendingChanges, finalSummary, currencySymbol);
        // The Spending tab doesn't reload on tab switch, so refresh it
        // now in case the user checks it next.
        loadSection({ name: "spending", listId: "spending-list", totalId: "spending-total" });
      }
    } catch (err) {
      // Not persisted: an error bubble shouldn't become part of the
      // conversation history sent to Gemini on the next turn.
      renderChatMessages();
      addErrorBubble(`Couldn't get a reply: ${err.message}`);
    } finally {
      chatInput.disabled = false;
      chatSendBtn.disabled = false;
      chatAttachBtn.disabled = false;
      chatInput.focus();
    }
  }

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendChatMessage(chatInput.value);
  });

  document.querySelectorAll(".chat-suggestion").forEach((btn) => {
    btn.addEventListener("click", () => sendChatMessage(btn.dataset.prompt));
  });

  chatClearBtn.addEventListener("click", () => {
    writeAll("chat", []);
    renderChatMessages();
  });

  renderChatMessages();
}
