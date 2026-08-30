// gemini.js — everything that talks to Google's Gemini API. The only
// module that makes network calls.

import { insert, readAll, writeAll } from "./storage.js";
import { buildSummary, buildBudgetContext } from "./analysis.js";

const GEMINI_MODEL = "gemini-3.5-flash";

// Lets the model record spending it hears about in the conversation (typed,
// or read off an attached receipt/statement) instead of just talking about
// it. We execute the call locally against `insert("spending", ...)` and
// hand the result back to Gemini so it can confirm naturally.
const LOG_SPENDING_TOOL = {
  name: "log_spending",
  description:
    "Records one or more NEW spending transactions the user described (in text or in an attached image/document), so they appear in the Spending tab. Do not use this to correct or add detail to something you just logged - that's update_last_spending, or you'll log it twice.",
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
              description:
                "Date as YYYY-MM-DD. Resolve relative dates (\"today\", \"yesterday\") against TODAY'S DATE given in the system instruction; omit only if genuinely unknown.",
            },
          },
          required: ["category", "amount"],
        },
      },
    },
    required: ["transactions"],
  },
};

// Corrects or fills in detail on the single transaction log_spending most
// recently created *in this conversation* - e.g. the user says what an
// already-logged expense was for, or that the amount was wrong. Without
// this, the model's only option was to call log_spending again, which
// created a second entry instead of fixing the first one and silently
// double-counted the amount.
const UPDATE_LAST_SPENDING_TOOL = {
  name: "update_last_spending",
  description:
    "Amends the single most recent transaction log_spending created in this conversation - use this when the user is correcting, categorizing, or adding detail to something already logged, NOT describing a separate new purchase. Only include the fields that changed.",
  parameters: {
    type: "OBJECT",
    properties: {
      category: { type: "STRING", description: "New category, if it changed." },
      amount: { type: "NUMBER", description: "New amount, if it changed." },
      note: { type: "STRING", description: "New or additional note, if it changed." },
      date: { type: "STRING", description: "New date as YYYY-MM-DD, if it changed." },
    },
  },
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

// Tracks the single most recently chat-logged transaction, so a
// correction ("it was for drugs (medication)") can amend it instead of
// creating a duplicate. Module-scoped: lives for as long as the page is
// open, same as the rest of the in-flight chat state - not persisted,
// which is fine, since a correction naturally happens moments after the
// original message in the same session.
let lastLoggedId = null;

// Executes one function call the model asked for. Returns the plain object
// to send back as that call's functionResponse.
function runToolCall(name, args) {
  if (name === "log_spending") {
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

    // Only track it when unambiguous - if several were logged at once,
    // there's no single "last one" left to correct later.
    lastLoggedId = inserted.length === 1 ? inserted[0].id : null;

    return { status: "ok", logged: inserted.length, transactions: inserted };
  }

  if (name === "update_last_spending") {
    if (!lastLoggedId) {
      return {
        status: "error",
        message:
          "There's no specific recently-logged transaction to amend - if this is a new expense, call log_spending instead.",
      };
    }

    const items = readAll("spending");
    const index = items.findIndex((i) => i.id === lastLoggedId);
    if (index === -1) {
      lastLoggedId = null;
      return { status: "error", message: "That transaction no longer exists." };
    }

    const patch = {};
    if (args?.category) patch.category = args.category;
    if (args?.amount != null) patch.amount = Number(args.amount);
    if (args?.note != null) patch.note = args.note;
    if (args?.date) patch.date = args.date;

    items[index] = { ...items[index], ...patch };
    writeAll("spending", items);

    return { status: "ok", updated: items[index] };
  }

  return { status: "error", message: `Unknown function "${name}"` };
}

// `history` is the full conversation so far: [{ role: "user"|"model", text }].
// The last entry should be the user's newest message - Gemini has no
// separate "send one message" call, the whole running transcript is
// resent every turn. `summary`/`currencySymbol` build a fresh system
// instruction each call, so budget edits mid-conversation (including ones
// this very call makes via log_spending) take effect on the very next
// reply. `attachments` (optional) are inline files - [{ mimeType, data }],
// `data` being base64 - attached only to the newest user turn.
// Returns { text, spendingChanges }, spendingChanges being
// [{ type: "logged"|"updated", category, amount, note, ... }].
export async function callGeminiChat(history, summary, currencySymbol, apiKey, attachments = []) {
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

  const spendingChanges = [];
  const MAX_TOOL_ROUNDS = 4;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const data = await generateContent(
      {
        systemInstruction: { parts: [{ text: buildBudgetContext(summary, currencySymbol) }] },
        contents,
        tools: [{ functionDeclarations: [LOG_SPENDING_TOOL, UPDATE_LAST_SPENDING_TOOL] }],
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
      // `summary` here is whichever is freshest: the one passed in, or -
      // if a tool ran this call - the one re-derived after it below. The
      // model's own prose can still get its arithmetic wrong (observed:
      // it occasionally re-adds a just-logged amount to an already-updated
      // total), so the caller renders this alongside the reply as the
      // actual ground truth, rather than trusting the model's stated numbers.
      return { text, spendingChanges, summary };
    }

    // The model asked to call one or more functions: run them locally,
    // hand back the results, and loop so it can give a final text reply
    // that takes the outcome into account.
    contents.push({ role: "model", parts: functionCalls });

    const responseParts = functionCalls.map(({ functionCall }) => {
      const result = runToolCall(functionCall.name, functionCall.args);
      if (result.transactions) {
        spendingChanges.push(...result.transactions.map((tx) => ({ type: "logged", ...tx })));
      }
      if (result.updated) {
        spendingChanges.push({ type: "updated", ...result.updated });
      }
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
