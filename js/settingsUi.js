// settingsUi.js — the Account tab: currency picker + Gemini key. Reads
// and writes through storage.js; updates the shared currencySymbol via
// state.js so every other module's rendering picks it up.

import { readSettings, writeSettings } from "./storage.js";
import { CURRENCIES, symbolFor } from "./currencies.js";
import { setCurrencySymbol } from "./state.js";
import { loadAll } from "./sections.js";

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

// Re-renders the Account tab from storage. Also called once at startup
// (see main.js) and again after every save, since saving can change the
// currency.
export function refreshAccountUi() {
  const settings = readSettings();

  currencySelect.innerHTML = "";
  for (const c of CURRENCIES) {
    const opt = document.createElement("option");
    opt.value = c.code;
    opt.textContent = `${c.code} — ${c.name} (${c.symbol})`;
    if (c.code === settings.currency) opt.selected = true;
    currencySelect.appendChild(opt);
  }

  setCurrencySymbol(symbolFor(settings.currency));

  geminiKeyStatus.textContent = settings.geminiApiKey
    ? `Current key: ${maskKey(settings.geminiApiKey)}`
    : "No key set yet — insights won't work until you add one.";
}

export function initSettingsUi() {
  settingsForm.addEventListener("submit", (e) => {
    e.preventDefault();

    const payload = { currency: currencySelect.value };
    if (geminiKeyInput.value.trim()) payload.geminiApiKey = geminiKeyInput.value.trim();

    writeSettings(payload);
    geminiKeyInput.value = "";
    settingsStatus.textContent = "Saved.";
    refreshAccountUi();
    loadAll();
  });
}
