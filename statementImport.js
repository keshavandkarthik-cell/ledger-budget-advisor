// statementImport.js
// Turns a raw bank/UPI CSV export into candidate `spending` rows.
// This module only parses and guesses — nothing here writes to storage.
// The route layer decides what actually gets saved, after the user reviews.

// Splits CSV text into rows of string cells. Handles quoted fields that
// contain commas, newlines, or escaped ("") quotes, since real bank exports
// use all of those.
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
  // last cell/row if the file doesn't end with a newline
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

// Header name -> logical column, matched case-insensitively against common
// bank/UPI export headers. Real statements vary a lot, so this is a
// best-effort match, not a guarantee.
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

// Keyword -> category, checked against the transaction description.
// Deliberately small and generic; users can always edit the category
// before importing.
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

  // dd/mm/yyyy or dd-mm-yyyy, the most common bank export format.
  // Built as a plain string rather than via Date/toISOString, since that
  // round-trip shifts the date by a day in timezones behind UTC.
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

// Parses raw CSV text into candidate spending rows: only debits (money out)
// are surfaced, since this feeds the spending tab. Returns
// { transactions, unmapped } — unmapped is true if the header row didn't
// look like a statement we recognize, so the caller can warn the user.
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
      // A single signed "amount" column: negative (or, failing that, a
      // separate credit column showing a value) means money out.
      if (raw < 0) {
        debitAmount = Math.abs(raw);
      } else if (columns.credit === undefined) {
        // No credit column to disambiguate — assume positive amount is a
        // debit, which matches how most UPI apps export spends.
        debitAmount = raw;
      }
    }

    if (columns.credit !== undefined && parseAmount(row[columns.credit]) > 0) {
      // This row is a credit (money in) - not a spend, skip it.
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

module.exports = { parseCSV, parseStatement };
