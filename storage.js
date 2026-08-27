// storage.js
// Dead-simple JSON-file storage. No DB needed for v1.
// Each "table" is just an array of objects saved to data/<name>.json

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "data");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function filePath(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

function readAll(name) {
  const p = filePath(name);
  if (!fs.existsSync(p)) return [];
  try {
    const raw = fs.readFileSync(p, "utf-8");
    return raw.trim() ? JSON.parse(raw) : [];
  } catch (err) {
    console.error(`Failed to read ${name}.json, returning empty array`, err);
    return [];
  }
}

function writeAll(name, items) {
  fs.writeFileSync(filePath(name), JSON.stringify(items, null, 2));
}

function insert(name, item) {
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

function remove(name, id) {
  const items = readAll(name);
  const filtered = items.filter((i) => i.id !== id);
  writeAll(name, filtered);
  return filtered.length !== items.length; // true if something was removed
}

// ---------- Settings ----------
// Not a list like the tables above - a single object, so it gets its own
// read/write pair instead of going through readAll/insert.
const SETTINGS_PATH = path.join(DATA_DIR, "settings.json");
const DEFAULT_SETTINGS = { currency: "INR", geminiApiKey: "" };

function readSettings() {
  if (!fs.existsSync(SETTINGS_PATH)) return { ...DEFAULT_SETTINGS };
  try {
    const raw = fs.readFileSync(SETTINGS_PATH, "utf-8");
    return { ...DEFAULT_SETTINGS, ...(raw.trim() ? JSON.parse(raw) : {}) };
  } catch (err) {
    console.error("Failed to read settings.json, using defaults", err);
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2));
  return next;
}

module.exports = { readAll, writeAll, insert, remove, readSettings, writeSettings };
