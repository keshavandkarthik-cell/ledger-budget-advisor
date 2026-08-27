// server.js
const express = require("express");
const path = require("path");
const { readAll, insert, remove, readSettings, writeSettings } = require("./storage");
const { buildSummary, buildAnalysisPrompt } = require("./analysis");
const { parseStatement } = require("./statementImport");
const { CURRENCIES, symbolFor } = require("./currencies");

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY_ENV = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";

// The env var is a fallback default; a key saved via the Account tab
// (data/settings.json) takes priority so it can be changed without
// restarting the server.
function resolveGeminiKey() {
  const settings = readSettings();
  return settings.geminiApiKey || GEMINI_API_KEY_ENV || "";
}

function maskKey(key) {
  if (!key) return "";
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

// Statement CSVs are bigger than typical CRUD payloads, hence the raised limit.
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

// ---------- Generic CRUD factory ----------
// income, emis, bills, spending all follow the same list/add/delete shape,
// so we generate the routes instead of repeating ourselves four times.
function registerCrud(name) {
  app.get(`/api/${name}`, (req, res) => {
    res.json(readAll(name));
  });

  app.post(`/api/${name}`, (req, res) => {
    if (!req.body || typeof req.body.amount === "undefined") {
      return res.status(400).json({ error: "amount is required" });
    }
    const item = insert(name, req.body);
    res.status(201).json(item);
  });

  app.delete(`/api/${name}/:id`, (req, res) => {
    const ok = remove(name, req.params.id);
    if (!ok) return res.status(404).json({ error: "not found" });
    res.status(204).end();
  });
}

["income", "emis", "bills", "spending"].forEach(registerCrud);

// ---------- Bank/UPI statement import for spending ----------
// Two-step: parse (no writes, lets the user review/edit) then import
// (writes exactly the rows the user confirmed).
app.post("/api/spending/parse-statement", (req, res) => {
  if (!req.body || typeof req.body.csv !== "string" || !req.body.csv.trim()) {
    return res.status(400).json({ error: "csv text is required" });
  }

  const { transactions, unmapped } = parseStatement(req.body.csv);

  if (unmapped) {
    return res.status(422).json({
      error:
        "Couldn't recognize this statement's columns. Expected a date, description, and debit/amount column.",
    });
  }

  res.json({ transactions });
});

app.post("/api/spending/import", (req, res) => {
  const items = req.body && req.body.items;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "items must be a non-empty array" });
  }

  const invalid = items.find((i) => typeof i.amount === "undefined" || Number(i.amount) <= 0);
  if (invalid) {
    return res.status(400).json({ error: "every item needs a positive amount" });
  }

  const inserted = items.map((item) =>
    insert("spending", {
      category: item.category || "uncategorized",
      amount: Number(item.amount),
      note: item.note || "",
      date: item.date || undefined,
      source: "import",
    })
  );

  res.status(201).json(inserted);
});

// ---------- Settings (currency + Gemini key) ----------
app.get("/api/currencies", (req, res) => {
  res.json(CURRENCIES);
});

app.get("/api/settings", (req, res) => {
  const settings = readSettings();
  const keyFromEnv = !settings.geminiApiKey && Boolean(GEMINI_API_KEY_ENV);
  res.json({
    currency: settings.currency,
    geminiApiKeySet: Boolean(resolveGeminiKey()),
    geminiApiKeyMasked: keyFromEnv
      ? `${maskKey(GEMINI_API_KEY_ENV)} (from environment)`
      : maskKey(settings.geminiApiKey),
  });
});

app.put("/api/settings", (req, res) => {
  const { currency, geminiApiKey } = req.body || {};
  const patch = {};

  if (typeof currency !== "undefined") {
    if (!CURRENCIES.some((c) => c.code === currency)) {
      return res.status(400).json({ error: "Unsupported currency code" });
    }
    patch.currency = currency;
  }

  if (typeof geminiApiKey === "string" && geminiApiKey.trim()) {
    patch.geminiApiKey = geminiApiKey.trim();
  }

  const updated = writeSettings(patch);
  res.json({
    currency: updated.currency,
    geminiApiKeySet: Boolean(resolveGeminiKey()),
    geminiApiKeyMasked: maskKey(updated.geminiApiKey) || maskKey(GEMINI_API_KEY_ENV),
  });
});

// ---------- Summary (pure math, no AI call) ----------
app.get("/api/summary", (req, res) => {
  const summary = buildSummary({
    income: readAll("income"),
    emis: readAll("emis"),
    bills: readAll("bills"),
    spending: readAll("spending"),
  });
  res.json(summary);
});

// ---------- AI analysis ----------
app.post("/api/analyze", async (req, res) => {
  const apiKey = resolveGeminiKey();
  if (!apiKey) {
    return res.status(500).json({
      error:
        "No Gemini API key set. Add one in the Account tab, or set GEMINI_API_KEY in your environment.",
    });
  }

  const settings = readSettings();
  const summary = buildSummary({
    income: readAll("income"),
    emis: readAll("emis"),
    bills: readAll("bills"),
    spending: readAll("spending"),
  });

  const prompt = buildAnalysisPrompt(summary, symbolFor(settings.currency));

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          // Thinking is off: this call only phrases numbers analysis.js
          // already computed, so there's nothing for the model to reason
          // through - and left on, its thinking tokens ate almost the
          // entire maxOutputTokens budget before any visible text came out.
          generationConfig: {
            maxOutputTokens: 600,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      console.error("Gemini API error:", errText);
      return res.status(502).json({ error: "AI request failed", details: errText });
    }

    const data = await response.json();
    const text = (data.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || "")
      .join("\n");

    if (!text) {
      // Gemini can return an empty candidate list if the prompt was blocked
      // by safety filters instead of an HTTP error.
      console.error("Gemini returned no text:", JSON.stringify(data));
      return res.status(502).json({ error: "AI returned no content", details: data });
    }

    res.json({ insight: text, summary });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Unexpected error calling AI" });
  }
});

app.listen(PORT, () => {
  console.log(`Dhana - Budget Advisor running at http://localhost:${PORT}`);
  if (!resolveGeminiKey()) {
    console.warn(
      "Warning: no Gemini API key set - /api/analyze will fail until you add one via the Account tab or GEMINI_API_KEY."
    );
  }
});
