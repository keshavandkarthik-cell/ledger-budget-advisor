// app.js — plain vanilla JS. All data lives in this browser's localStorage
// (see data.js); nothing is sent anywhere except the Gemini call you
// trigger yourself from the Insights tab.

const sections = [
  { name: "income", listId: "income-list", totalId: "income-total", formId: "income-form" },
  { name: "emis", listId: "emi-list", totalId: "emi-total", formId: "emi-form" },
  { name: "bills", listId: "bill-list", totalId: "bill-total", formId: "bill-form" },
  { name: "spending", listId: "spending-list", totalId: "spending-total", formId: "spending-form" },
];

// Updated once settings load; ₹ is just the pre-load default.
let currencySymbol = "₹";

function itemLabel(name, item) {
  if (name === "income") return `${item.name} — ${currencySymbol}${item.amount}/mo`;
  if (name === "emis")
    return `${item.name} — ${currencySymbol}${item.amount}/mo${
      item.remainingMonths != null ? ` · ${item.remainingMonths} mo left` : ""
    }${item.interestRate != null ? ` · ${item.interestRate}%` : ""}`;
  if (name === "bills") return `${item.name} — ${currencySymbol}${item.amount}/mo`;
  if (name === "spending")
    return `${item.category} — ${currencySymbol}${item.amount}${item.note ? ` · ${item.note}` : ""}${
      item.date ? ` · ${item.date}` : ""
    }`;
  return JSON.stringify(item);
}

function loadSection({ name, listId, totalId }) {
  const items = readAll(name);
  const list = document.getElementById(listId);
  list.innerHTML = "";

  let total = 0;
  for (const item of items) {
    total += Number(item.amount) || 0;
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = itemLabel(name, item);

    const del = document.createElement("button");
    del.textContent = "remove";
    del.addEventListener("click", () => {
      remove(name, item.id);
      loadSection({ name, listId, totalId });
    });

    li.appendChild(span);
    li.appendChild(del);
    list.appendChild(li);
  }

  document.getElementById(totalId).textContent = `${currencySymbol}${total.toFixed(0)}`;
}

function wireForm({ name, formId, listId, totalId }) {
  const form = document.getElementById(formId);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const formData = new FormData(form);
    const payload = {};
    for (const [key, value] of formData.entries()) {
      if (value === "") continue;
      payload[key] = key === "amount" || key === "remainingMonths" || key === "interestRate"
        ? Number(value)
        : value;
    }
    insert(name, payload);
    form.reset();
    loadSection({ name, listId, totalId });
  });
}

function loadAll() {
  // Each section renders independently - one bad section's data must
  // never stop forEach partway through and leave the rest unrendered.
  sections.forEach((section) => {
    try {
      loadSection(section);
    } catch (err) {
      console.error(`Failed to load section "${section.name}"`, err);
    }
  });
}

// ---------- Tabs ----------
document.getElementById("tabs").addEventListener("click", (e) => {
  const btn = e.target.closest(".tab-btn");
  if (!btn) return;

  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  btn.classList.add("active");

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.hidden = panel.dataset.tab !== btn.dataset.tab;
  });
});

sections.forEach(wireForm);

// ---------- Statement import ----------
const statementFile = document.getElementById("statement-file");
const importError = document.getElementById("import-error");
const importPreview = document.getElementById("import-preview");
const importRows = document.getElementById("import-rows");
const importConfirmBtn = document.getElementById("import-confirm-btn");

function showImportError(message) {
  importError.textContent = message;
  importError.hidden = false;
  importPreview.hidden = true;
}

function renderImportRows(transactions) {
  importRows.innerHTML = "";

  transactions.forEach((tx) => {
    const tr = document.createElement("tr");

    const checkCell = document.createElement("td");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = true;
    checkCell.appendChild(check);

    const dateCell = document.createElement("td");
    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.value = tx.date || "";
    dateInput.dataset.field = "date";
    dateCell.appendChild(dateInput);

    const noteCell = document.createElement("td");
    const noteInput = document.createElement("input");
    noteInput.type = "text";
    noteInput.value = tx.note || "";
    noteInput.dataset.field = "note";
    noteCell.appendChild(noteInput);

    const categoryCell = document.createElement("td");
    const categoryInput = document.createElement("input");
    categoryInput.type = "text";
    categoryInput.value = tx.category || "uncategorized";
    categoryInput.dataset.field = "category";
    categoryCell.appendChild(categoryInput);

    const amountCell = document.createElement("td");
    const amountInput = document.createElement("input");
    amountInput.type = "number";
    amountInput.min = "0";
    amountInput.step = "0.01";
    amountInput.value = tx.amount;
    amountInput.dataset.field = "amount";
    amountCell.appendChild(amountInput);

    tr.appendChild(checkCell);
    tr.appendChild(dateCell);
    tr.appendChild(noteCell);
    tr.appendChild(categoryCell);
    tr.appendChild(amountCell);
    importRows.appendChild(tr);
  });

  importError.hidden = true;
  importPreview.hidden = false;
}

statementFile.addEventListener("change", async () => {
  const file = statementFile.files[0];
  if (!file) return;

  importError.hidden = true;
  importPreview.hidden = true;

  try {
    const csv = await file.text();
    const { transactions, unmapped } = parseStatement(csv);

    if (unmapped) {
      showImportError(
        "Couldn't recognize this statement's columns. Expected a date, description, and debit/amount column."
      );
      return;
    }

    if (transactions.length === 0) {
      showImportError("No spending transactions found in that file.");
      return;
    }

    renderImportRows(transactions);
  } catch (err) {
    showImportError(err.message);
  }
});

importConfirmBtn.addEventListener("click", () => {
  const rows = Array.from(importRows.querySelectorAll("tr"));
  const items = [];

  for (const row of rows) {
    const checked = row.querySelector('input[type="checkbox"]').checked;
    if (!checked) continue;

    const item = {};
    row.querySelectorAll("input[data-field]").forEach((input) => {
      item[input.dataset.field] =
        input.dataset.field === "amount" ? Number(input.value) : input.value;
    });
    if (item.amount > 0) items.push(item);
  }

  if (items.length === 0) {
    showImportError("Select at least one transaction to import.");
    return;
  }

  for (const item of items) {
    insert("spending", {
      category: item.category || "uncategorized",
      amount: Number(item.amount),
      note: item.note || "",
      date: item.date || undefined,
      source: "import",
    });
  }

  importPreview.hidden = true;
  statementFile.value = "";
  loadSection({ name: "spending", listId: "spending-list", totalId: "spending-total" });
});

// ---------- Account settings (currency + Gemini key) ----------
const currencySelect = document.getElementById("currency-select");
const geminiKeyInput = document.getElementById("gemini-key-input");
const geminiKeyStatus = document.getElementById("gemini-key-status");
const settingsForm = document.getElementById("settings-form");
const settingsStatus = document.getElementById("settings-status");

function maskKey(key) {
  if (!key) return "";
  const str = String(key);
  if (str.length <= 8) return "••••";
  return `${str.slice(0, 4)}…${str.slice(-4)}`;
}

function loadSettings() {
  const settings = readSettings();

  currencySelect.innerHTML = "";
  for (const c of CURRENCIES) {
    const opt = document.createElement("option");
    opt.value = c.code;
    opt.textContent = `${c.code} — ${c.name} (${c.symbol})`;
    if (c.code === settings.currency) opt.selected = true;
    currencySelect.appendChild(opt);
  }

  currencySymbol = symbolFor(settings.currency);

  geminiKeyStatus.textContent = settings.geminiApiKey
    ? `Current key: ${maskKey(settings.geminiApiKey)}`
    : "No key set yet — insights won't work until you add one.";
}

settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();

  const payload = { currency: currencySelect.value };
  if (geminiKeyInput.value.trim()) payload.geminiApiKey = geminiKeyInput.value.trim();

  writeSettings(payload);
  geminiKeyInput.value = "";
  settingsStatus.textContent = "Saved.";
  loadSettings();
  loadAll();
});

// ---------- Insights (chat) ----------
// Conversation persists in localStorage as an array of
// { role: "user"|"model", text }, mirroring exactly the shape Gemini's
// API expects - so sending a message just means writing to that array
// and handing the whole thing to callGeminiChat.
const chatMessagesEl = document.getElementById("chat-messages");
const chatEmptyEl = document.getElementById("chat-empty");
const chatForm = document.getElementById("chat-form");
const chatInput = document.getElementById("chat-input");
const chatSendBtn = chatForm.querySelector("button");
const chatClearBtn = document.getElementById("chat-clear-btn");
const chatAttachBtn = document.getElementById("chat-attach-btn");
const chatFileInput = document.getElementById("chat-file-input");
const chatAttachmentsEl = document.getElementById("chat-attachments");

// Attachments for the message currently being composed - never persisted;
// only the model's resulting text (and whatever it logged) survives past
// this turn. { name, mimeType, data (base64) }
let pendingAttachments = [];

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

function addLoggedBubble(loggedTransactions, currencySymbol) {
  const bubble = document.createElement("div");
  bubble.className = "chat-bubble logged";
  const lines = loggedTransactions
    .map((tx) => `${tx.category} — ${currencySymbol}${tx.amount}${tx.note ? ` (${tx.note})` : ""}`)
    .join("\n");
  bubble.textContent = `✓ Logged to Spending:\n${lines}`;
  chatMessagesEl.appendChild(bubble);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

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

    const { text: reply, loggedTransactions } = await callGeminiChat(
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

    if (loggedTransactions.length > 0) {
      addLoggedBubble(loggedTransactions, currencySymbol);
      // The Spending tab doesn't reload on tab switch, so refresh it now
      // in case the user checks it next.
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

// Currency has to be known before totals are rendered, so settings load
// first. Wrapped defensively: one unexpected value in settings (e.g.
// corrupted localStorage) must never stop loadAll() from running -
// otherwise every section silently stays empty on load.
try {
  loadSettings();
} catch (err) {
  console.error("Failed to load settings, falling back to defaults", err);
}
loadAll();
