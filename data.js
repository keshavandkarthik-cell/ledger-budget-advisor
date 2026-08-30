// data.js — all the logic that used to live server-side (storage.js,
// analysis.js, currencies.js, statementImport.js), ported to run in the
// browser. No build step: plain scripts, shared global scope.
//
// Storage moved from JSON files on a server to localStorage in the
// browser. That means: no more central data shared across devices, but
// also nothing ever leaves this browser except the Gemini API call you
// explicitly trigger from the Insights tab (sent straight to Google,
// using the key you enter in the Account tab).

// ---------- Storage (was storage.js, backed by fs) ----------
const LS_PREFIX = "ledger:";

function lsKey(name) {
  return LS_PREFIX + name;
}

function readAll(name) {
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

function writeAll(name, items) {
  localStorage.setItem(lsKey(name), JSON.stringify(items));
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
  return filtered.length !== items.length;
}

const DEFAULT_SETTINGS = { currency: "INR", geminiApiKey: "" };

function readSettings() {
  try {
    const raw = localStorage.getItem(lsKey("settings"));
    return { ...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {}) };
  } catch (err) {
    console.error("Failed to read settings from localStorage, using defaults", err);
    return { ...DEFAULT_SETTINGS };
  }
}

function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  localStorage.setItem(lsKey("settings"), JSON.stringify(next));
  return next;
}

// ---------- Currencies (was currencies.js) ----------
const CURRENCIES = [
  { code: "INR", symbol: "₹", name: "Indian Rupee" },
  { code: "USD", symbol: "$", name: "US Dollar" },
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "GBP", symbol: "£", name: "British Pound" },
  { code: "AUD", symbol: "A$", name: "Australian Dollar" },
  { code: "CAD", symbol: "C$", name: "Canadian Dollar" },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar" },
  { code: "AED", symbol: "د.إ", name: "UAE Dirham" },
  { code: "JPY", symbol: "¥", name: "Japanese Yen" },
  { code: "MYR", symbol: "RM", name: "Malaysian Ringgit" },
  { code: "CNY", symbol: "¥", name: "Chinese Yuan" },
  { code: "CHF", symbol: "Fr", name: "Swiss Franc" },
  { code: "NZD", symbol: "NZ$", name: "New Zealand Dollar" },
  { code: "HKD", symbol: "HK$", name: "Hong Kong Dollar" },
  { code: "THB", symbol: "฿", name: "Thai Baht" },
  { code: "IDR", symbol: "Rp", name: "Indonesian Rupiah" },
  { code: "PHP", symbol: "₱", name: "Philippine Peso" },
  { code: "KRW", symbol: "₩", name: "South Korean Won" },
  { code: "ZAR", symbol: "R", name: "South African Rand" },
];

function symbolFor(code) {
  const match = CURRENCIES.find((c) => c.code === code);
  return match ? match.symbol : "₹";
}

// ---------- Analysis (was analysis.js) ----------
// All the plain math happens here BEFORE we call the AI. The AI's job is
// just to turn numbers we've already computed into a clear "here's what
// to cut" message - it should not be doing the arithmetic.

function monthKey(dateStr) {
  const d = dateStr ? new Date(dateStr) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function sum(items) {
  return items.reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
}

function buildSummary({ income, emis, bills, spending }) {
  const totalIncome = sum(income);
  const totalEMI = sum(emis);
  const totalBills = sum(bills);

  const thisMonth = monthKey();
  const lastMonthDate = new Date();
  lastMonthDate.setMonth(lastMonthDate.getMonth() - 1);
  const lastMonth = monthKey(lastMonthDate.toISOString());

  const spendingThisMonth = spending.filter(
    (s) => monthKey(s.date || s.createdAt) === thisMonth
  );
  const spendingLastMonth = spending.filter(
    (s) => monthKey(s.date || s.createdAt) === lastMonth
  );

  const totalSpendingThisMonth = sum(spendingThisMonth);
  const totalSpendingLastMonth = sum(spendingLastMonth);

  const categoryTotals = {};
  for (const s of spendingThisMonth) {
    const cat = s.category || "uncategorized";
    categoryTotals[cat] = (categoryTotals[cat] || 0) + Number(s.amount || 0);
  }

  const lastMonthCategoryTotals = {};
  for (const s of spendingLastMonth) {
    const cat = s.category || "uncategorized";
    lastMonthCategoryTotals[cat] =
      (lastMonthCategoryTotals[cat] || 0) + Number(s.amount || 0);
  }

  const categories = Object.keys(categoryTotals)
    .map((cat) => ({
      category: cat,
      thisMonth: categoryTotals[cat],
      lastMonth: lastMonthCategoryTotals[cat] || 0,
      change: lastMonthCategoryTotals[cat]
        ? Math.round(
            ((categoryTotals[cat] - lastMonthCategoryTotals[cat]) /
              lastMonthCategoryTotals[cat]) *
              100
          )
        : null,
    }))
    .sort((a, b) => b.thisMonth - a.thisMonth);

  const fixedCosts = totalEMI + totalBills;
  const leftoverAfterFixed = totalIncome - fixedCosts;
  const leftoverAfterSpending = leftoverAfterFixed - totalSpendingThisMonth;

  const emiToIncomeRatio = totalIncome
    ? Math.round((totalEMI / totalIncome) * 100)
    : null;

  return {
    totalIncome,
    totalEMI,
    totalBills,
    fixedCosts,
    totalSpendingThisMonth,
    totalSpendingLastMonth,
    leftoverAfterFixed,
    leftoverAfterSpending,
    emiToIncomeRatio,
    categories,
    emis,
    bills,
  };
}

// Builds the system instruction for the Insights chat: a persona plus the
// user's current numbers, already computed. Recomputed fresh on every
// message sent (see callGeminiChat below), so if the user edits their
// budget mid-conversation, the very next reply sees the updated numbers -
// the model is only ever asked to talk about numbers we hand it, never to
// calculate anything itself.
function buildBudgetContext(summary, currencySymbol = "₹") {
  const categoryLines = summary.categories
    .map((c) => {
      const changeStr =
        c.change === null
          ? "(no last-month data yet)"
          : `(${c.change > 0 ? "+" : ""}${c.change}% vs last month)`;
      return `- ${c.category}: ${currencySymbol}${c.thisMonth.toFixed(0)} ${changeStr}`;
    })
    .join("\n");

  const emiLines = summary.emis
    .map(
      (e) =>
        `- ${e.name}: ${currencySymbol}${e.amount}/mo, ${e.remainingMonths ?? "?"} months left, ${
          e.interestRate ?? "?"
        }% interest`
    )
    .join("\n");

  const billLines = summary.bills
    .map((b) => `- ${b.name}: ${currencySymbol}${b.amount}/mo`)
    .join("\n");

  return `You are a blunt but kind personal finance assistant, chatting with the user about their own budget. Use ONLY the numbers below as ground truth - they are already computed, so never redo the arithmetic yourself or guess at numbers not given here. Be specific and reference actual numbers. Do not give investment or stock advice. Keep replies conversational and reasonably concise (a few sentences, unless the user asks for more detail); short bullet points are fine for listing multiple items, but avoid headers. It's fine to ask the user a clarifying question if that would genuinely help.

If the user tells you about money they spent - in text, or in an attached receipt/photo/document - call log_spending to record it so it shows up in their Spending tab. Only log amounts they actually stated or that are clearly shown in an attachment; never invent one. The numbers below already include everything logged so far, so don't re-log something already reflected in them just because it comes up again in conversation.

After a log_spending call, the numbers you're given above have ALREADY been updated to include what you just logged. When confirming, read "Total spending this month" and "Leftover after fixed costs and spending" directly from those numbers - do not add the just-logged amount to them yourself, that would double-count it.

MONTHLY INCOME: ${currencySymbol}${summary.totalIncome}

EMIs:
${emiLines || "(none)"}

RECURRING BILLS:
${billLines || "(none)"}

SPENDING BY CATEGORY THIS MONTH (with change vs last month):
${categoryLines || "(no spending logged yet)"}

SUMMARY MATH (already computed, do not redo it):
- Fixed costs (EMIs + bills): ${currencySymbol}${summary.fixedCosts}
- EMI as % of income: ${summary.emiToIncomeRatio ?? "N/A"}%
- Total spending this month: ${currencySymbol}${summary.totalSpendingThisMonth}
- Leftover after fixed costs and spending: ${currencySymbol}${summary.leftoverAfterSpending}

Address the user directly, second person ("you").`;
}

// ---------- Statement import (was statementImport.js) ----------
// Turns a raw bank statement CSV export into candidate `spending` rows. Only
// parses and guesses - the caller decides what actually gets saved,
// after the user reviews the preview table.

function parseCSV(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += c;
    }
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const HEADER_ALIASES = {
  date: ["date", "txn date", "transaction date", "value date", "posting date"],
  description: [
    "description",
    "narration",
    "particulars",
    "details",
    "remarks",
    "transaction details",
  ],
  debit: ["debit", "withdrawal", "withdrawal amt", "withdrawal amount", "dr"],
  credit: ["deposit", "credit", "deposit amt", "deposit amount", "cr"],
  amount: ["amount", "transaction amount"],
};

function normalizeHeader(h) {
  return h.trim().toLowerCase().replace(/\s+/g, " ");
}

function detectColumns(headerRow) {
  const normalized = headerRow.map(normalizeHeader);
  const columns = {};

  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = normalized.findIndex((h) => aliases.includes(h));
    if (idx !== -1) columns[field] = idx;
  }

  return columns;
}

const CATEGORY_KEYWORDS = [
  [/swiggy|zomato|restaurant|cafe|food/i, "Food"],
  [/uber|ola|rapido|fuel|petrol|diesel|metro/i, "Transport"],
  [/amazon|flipkart|myntra|ajio|shopping/i, "Shopping"],
  [/netflix|spotify|prime|hotstar|subscription/i, "Subscriptions"],
  [/electricity|water bill|gas bill|broadband|wifi|utility|utilities/i, "Utilities"],
  [/pharmacy|hospital|clinic|medical|doctor/i, "Health"],
  [/rent/i, "Rent"],
  [/grocery|supermarket|bigbasket|blinkit|zepto/i, "Groceries"],
];

function guessCategory(description) {
  const desc = description || "";
  for (const [pattern, category] of CATEGORY_KEYWORDS) {
    if (pattern.test(desc)) return category;
  }
  return "uncategorized";
}

function parseAmount(str) {
  if (!str) return 0;
  const cleaned = str.replace(/[^0-9.\-]/g, "");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseDate(str) {
  if (!str) return undefined;
  const trimmed = str.trim();

  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    let [, d, m, y] = dmy;
    if (y.length === 2) y = `20${y}`;
    const date = new Date(Number(y), Number(m) - 1, Number(d));
    if (!Number.isNaN(date.getTime())) {
      return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    }
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);

  return undefined;
}

function parseStatement(csvText) {
  const rows = parseCSV(csvText);
  if (rows.length < 2) {
    return { transactions: [], unmapped: true };
  }

  const [headerRow, ...dataRows] = rows;
  const columns = detectColumns(headerRow);

  const hasAmountColumn =
    columns.debit !== undefined || columns.amount !== undefined;
  if (columns.date === undefined || columns.description === undefined || !hasAmountColumn) {
    return { transactions: [], unmapped: true };
  }

  const transactions = [];

  for (const row of dataRows) {
    const description = (row[columns.description] || "").trim();

    let debitAmount = 0;
    if (columns.debit !== undefined) {
      debitAmount = parseAmount(row[columns.debit]);
    } else if (columns.amount !== undefined) {
      const raw = parseAmount(row[columns.amount]);
      if (raw < 0) {
        debitAmount = Math.abs(raw);
      } else if (columns.credit === undefined) {
        debitAmount = raw;
      }
    }

    if (columns.credit !== undefined && parseAmount(row[columns.credit]) > 0) {
      continue;
    }

    if (!debitAmount || debitAmount <= 0) continue;

    transactions.push({
      date: parseDate(row[columns.date]),
      note: description,
      amount: Math.round(debitAmount * 100) / 100,
      category: guessCategory(description),
    });
  }

  return { transactions, unmapped: false };
}

// ---------- Gemini call (was the /api/analyze route) ----------
const GEMINI_MODEL = "gemini-3.5-flash";

// Lets the model record spending it hears about in the conversation (typed,
// or read off an attached receipt/statement) instead of just talking about
// it. We execute the call locally against `insert("spending", ...)` and
// hand the result back to Gemini so it can confirm naturally.
const LOG_SPENDING_TOOL = {
  functionDeclarations: [
    {
      name: "log_spending",
      description:
        "Records one or more spending transactions the user described (in text or in an attached image/document), so they appear in the Spending tab.",
      parameters: {
        type: "OBJECT",
        properties: {
          transactions: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                category: {
                  type: "STRING",
                  description:
                    "Short category, e.g. Food, Transport, Shopping, Groceries, Utilities, Health, Rent, Subscriptions. Use uncategorized if unclear.",
                },
                amount: { type: "NUMBER", description: "Amount spent, as a positive number." },
                note: { type: "STRING", description: "Optional short description of the purchase." },
                date: {
                  type: "STRING",
                  description: "Date as YYYY-MM-DD if known; omit to default to today.",
                },
              },
              required: ["category", "amount"],
            },
          },
        },
        required: ["transactions"],
      },
    },
  ],
};

function parseGeminiError(errText) {
  // Google's error body is JSON with a human-readable .error.message -
  // surface just that instead of dumping the whole raw JSON blob into a
  // chat bubble. Falls back to the raw text if it doesn't parse.
  try {
    const parsed = JSON.parse(errText);
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // not JSON - fall through to raw text
  }
  return errText;
}

async function generateContent(body, apiKey) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
    }
  );

  if (!response.ok) {
    throw new Error(parseGeminiError(await response.text()));
  }

  return response.json();
}

// Executes one function call the model asked for. Returns the plain object
// to send back as that call's functionResponse.
function runToolCall(name, args) {
  if (name !== "log_spending") {
    return { status: "error", message: `Unknown function "${name}"` };
  }

  const transactions = Array.isArray(args?.transactions) ? args.transactions : [];
  const inserted = transactions
    .filter((tx) => tx && Number(tx.amount) > 0)
    .map((tx) =>
      insert("spending", {
        category: tx.category || "uncategorized",
        amount: Number(tx.amount),
        note: tx.note || "",
        date: tx.date || undefined,
        source: "chat",
      })
    );

  return { status: "ok", logged: inserted.length, transactions: inserted };
}

// `history` is the full conversation so far: [{ role: "user"|"model", text }].
// The last entry should be the user's newest message - Gemini has no
// separate "send one message" call, the whole running transcript is
// resent every turn. `summary`/`currencySymbol` build a fresh system
// instruction each call, so budget edits mid-conversation (including ones
// this very call makes via log_spending) take effect on the very next
// reply. `attachments` (optional) are inline files - [{ mimeType, data }],
// `data` being base64 - attached only to the newest user turn.
// Returns { text, loggedTransactions }.
async function callGeminiChat(history, summary, currencySymbol, apiKey, attachments = []) {
  const contents = history.map((m, i) => {
    const parts = [{ text: m.text }];
    const isLastUserTurn = i === history.length - 1 && m.role === "user";
    if (isLastUserTurn) {
      for (const att of attachments) {
        parts.push({ inlineData: { mimeType: att.mimeType, data: att.data } });
      }
    }
    return { role: m.role, parts };
  });

  const loggedTransactions = [];
  const MAX_TOOL_ROUNDS = 4;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const data = await generateContent(
      {
        systemInstruction: { parts: [{ text: buildBudgetContext(summary, currencySymbol) }] },
        contents,
        tools: [LOG_SPENDING_TOOL],
        // Thinking is off: this call only talks about numbers we already
        // computed (or logs numbers the user/attachment already stated),
        // so there's nothing for the model to reason through - left on,
        // its thinking tokens eat the maxOutputTokens budget before any
        // visible text comes out.
        generationConfig: {
          maxOutputTokens: 800,
          thinkingConfig: { thinkingBudget: 0 },
        },
      },
      apiKey
    );

    const parts = data.candidates?.[0]?.content?.parts || [];
    const functionCalls = parts.filter((p) => p.functionCall);

    if (functionCalls.length === 0) {
      const text = parts.map((p) => p.text || "").join("\n");
      if (!text) {
        throw new Error("AI returned no content (it may have been blocked by safety filters)");
      }
      return { text, loggedTransactions };
    }

    // The model asked to call one or more functions: run them locally,
    // hand back the results, and loop so it can give a final text reply
    // that takes the outcome into account.
    contents.push({ role: "model", parts: functionCalls });

    const responseParts = functionCalls.map(({ functionCall }) => {
      const result = runToolCall(functionCall.name, functionCall.args);
      if (result.transactions) loggedTransactions.push(...result.transactions);
      return { functionResponse: { name: functionCall.name, response: result } };
    });

    // Re-derive the summary so the next round's context (and the model's
    // final reply) reflects what was just logged.
    summary = buildSummary({
      income: readAll("income"),
      emis: readAll("emis"),
      bills: readAll("bills"),
      spending: readAll("spending"),
    });

    contents.push({ role: "function", parts: responseParts });
  }

  throw new Error("The assistant kept trying to make changes without giving a final answer.");
}
