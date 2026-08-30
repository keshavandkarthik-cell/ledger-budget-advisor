// storage.js — localStorage-backed persistence. Was JSON files on a
// server (storage.js, fs-backed) before the app went fully static; the
// shape (readAll/insert/remove for list "tables", read/writeSettings for
// the one settings object) carried over unchanged.

const LS_PREFIX = "ledger:";

function lsKey(name) {
  return LS_PREFIX + name;
}

export function readAll(name) {
  try {
    const raw = localStorage.getItem(lsKey(name));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    // Valid JSON but the wrong shape (e.g. a stray number or object) would
    // otherwise pass through and blow up the first `for...of` over it.
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error(`Failed to read ${name} from localStorage, returning empty array`, err);
    return [];
  }
}

export function writeAll(name, items) {
  localStorage.setItem(lsKey(name), JSON.stringify(items));
}

export function insert(name, item) {
  const items = readAll(name);
  const newItem = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    createdAt: new Date().toISOString(),
    ...item,
  };
  items.push(newItem);
  writeAll(name, items);
  return newItem;
}

export function remove(name, id) {
  const items = readAll(name);
  const filtered = items.filter((i) => i.id !== id);
  writeAll(name, filtered);
  return filtered.length !== items.length;
}

const DEFAULT_SETTINGS = { currency: "INR", geminiApiKey: "" };

export function readSettings() {
  try {
    const raw = localStorage.getItem(lsKey("settings"));
    return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
  } catch (err) {
    console.error("Failed to read settings from localStorage, using defaults", err);
    return { ...DEFAULT_SETTINGS };
  }
}

export function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  localStorage.setItem(lsKey("settings"), JSON.stringify(next));
  return next;
}
