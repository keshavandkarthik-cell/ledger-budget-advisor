// app.js — plain vanilla JS, no framework needed for this.

const sections = [
  { name: "income", listId: "income-list", totalId: "income-total", formId: "income-form" },
  { name: "emis", listId: "emi-list", totalId: "emi-total", formId: "emi-form" },
  { name: "bills", listId: "bill-list", totalId: "bill-total", formId: "bill-form" },
  { name: "spending", listId: "spending-list", totalId: "spending-total", formId: "spending-form" },
];

// Updated once /api/settings resolves; ₹ is just the pre-load default.
let currencySymbol = "₹";

async function fetchJSON(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  // DELETE returns no body
  if (res.status === 204) return null;
  return res.json();
}

function itemLabel(name, item) {
  if (name === "income") return `${item.name} — ${currencySymbol}${item.amount}/mo`;
  if (name === "emis")
    return `${item.name} — ${currencySymbol}${item.amount}/mo${
      item.remainingMonths ? ` · ${item.remainingMonths} mo left` : ""
    }${item.interestRate ? ` · ${item.interestRate}%` : ""}`;
  if (name === "bills") return `${item.name} — ${currencySymbol}${item.amount}/mo`;
  if (name === "spending")
    return `${item.category} — ${currencySymbol}${item.amount}${item.note ? ` · ${item.note}` : ""}${
      item.date ? ` · ${item.date}` : ""
    }`;
  return JSON.stringify(item);
}

async function loadSection({ name, listId, totalId }) {
  const items = await fetchJSON(`/api/${name}`);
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
    del.addEventListener("click", async () => {
      await fetchJSON(`/api/${name}/${item.id}`, { method: "DELETE" });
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
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const formData = new FormData(form);
    const payload = {};
    for (const [key, value] of formData.entries()) {
      if (value === "") continue;
      payload[key] = key === "amount" || key === "remainingMonths" || key === "interestRate"
        ? Number(value)
        : value;
    }
    await fetchJSON(`/api/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    form.reset();
    loadSection({ name, listId, totalId });
  });
}

function loadAll() {
  sections.forEach(loadSection);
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

// Currency has to be known before totals are rendered, so settings load first.
loadSettings().then(loadAll);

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

  transactions.forEach((tx, i) => {
    const tr = document.createElement("tr");

    const checkCell = document.createElement("td");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = true;
    check.dataset.index = i;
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
    tr.dataset.row = "1";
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
    const { transactions } = await fetchJSON("/api/spending/parse-statement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv }),
    });

    if (transactions.length === 0) {
      showImportError("No spending transactions found in that file.");
      return;
    }

    renderImportRows(transactions);
  } catch (err) {
    showImportError(err.message);
  }
});

importConfirmBtn.addEventListener("click", async () => {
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

  importConfirmBtn.disabled = true;
  try {
    await fetchJSON("/api/spending/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    importPreview.hidden = true;
    statementFile.value = "";
    loadSection({ name: "spending", listId: "spending-list", totalId: "spending-total" });
  } catch (err) {
    showImportError(err.message);
  } finally {
    importConfirmBtn.disabled = false;
  }
});

// ---------- Account settings (currency + Gemini key) ----------
const currencySelect = document.getElementById("currency-select");
const geminiKeyInput = document.getElementById("gemini-key-input");
const geminiKeyStatus = document.getElementById("gemini-key-status");
const settingsForm = document.getElementById("settings-form");
const settingsStatus = document.getElementById("settings-status");

async function loadSettings() {
  try {
    const [currencies, settings] = await Promise.all([
      fetchJSON("/api/currencies"),
      fetchJSON("/api/settings"),
    ]);

    currencySelect.innerHTML = "";
    for (const c of currencies) {
      const opt = document.createElement("option");
      opt.value = c.code;
      opt.textContent = `${c.code} — ${c.name} (${c.symbol})`;
      if (c.code === settings.currency) opt.selected = true;
      currencySelect.appendChild(opt);
    }

    currencySymbol =
      (currencies.find((c) => c.code === settings.currency) || {}).symbol || "₹";

    geminiKeyStatus.textContent = settings.geminiApiKeySet
      ? `Current key: ${settings.geminiApiKeyMasked}`
      : "No key set yet — insights won't work until you add one.";
  } catch (err) {
    settingsStatus.textContent = `Couldn't load settings: ${err.message}`;
  }
}

settingsForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  settingsStatus.textContent = "Saving…";

  const payload = { currency: currencySelect.value };
  if (geminiKeyInput.value.trim()) payload.geminiApiKey = geminiKeyInput.value.trim();

  try {
    await fetchJSON("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    geminiKeyInput.value = "";
    settingsStatus.textContent = "Saved.";
    await loadSettings();
    loadAll();
  } catch (err) {
    settingsStatus.textContent = `Couldn't save: ${err.message}`;
  }
});

// ---------- Analysis ----------
const analyzeBtn = document.getElementById("analyze-btn");
const output = document.getElementById("analysis-output");

analyzeBtn.addEventListener("click", async () => {
  output.className = "analysis-output loading";
  output.textContent = "Crunching your numbers…";
  analyzeBtn.disabled = true;

  try {
    const result = await fetchJSON("/api/analyze", { method: "POST" });
    output.className = "analysis-output";
    output.textContent = result.insight;
  } catch (err) {
    output.className = "analysis-output error";
    output.textContent = `Couldn't get an analysis: ${err.message}`;
  } finally {
    analyzeBtn.disabled = false;
  }
});
