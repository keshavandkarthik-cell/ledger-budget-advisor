# Ledger — Budget Advisor

Track income, EMIs, bills, and spending — and get an AI-generated read on what
to cut back on, based on your actual numbers.

Fully static — no server, no database, no build step. Runs on GitHub Pages.

## How it's built

Plain HTML/CSS/JS, no framework, no build step, no bundler — `index.html`
loads `js/main.js` as a native ES module, which imports everything else.
One file per concern:

| File | What it does |
| --- | --- |
| `js/state.js` | The one bit of state shared across modules: the active currency symbol |
| `js/storage.js` | `localStorage`-backed CRUD + settings |
| `js/currencies.js` | Supported currency list |
| `js/analysis.js` | Budget math (`buildSummary`) + the AI's system instruction (`buildBudgetContext`) |
| `js/statementImport.js` | Bank statement CSV parsing |
| `js/gemini.js` | The Gemini API call — chat + tool calling. The only file that makes network requests |
| `js/sections.js` | Income / EMIs / Bills / Spending tabs (CRUD UI) |
| `js/tabs.js` | Top nav switching |
| `js/statementImportUi.js` | Spending tab's CSV upload → preview → confirm flow |
| `js/settingsUi.js` | Account tab (currency + Gemini key) |
| `js/chat.js` | Insights tab — the chat itself |

- **Storage**: `localStorage`, in this browser, on this device. There's no
  server and nothing is synced — data lives wherever you open the page.
- **Math vs AI split**: all totals, ratios, and month-over-month comparisons
  are computed in plain JS (`analysis.js`'s `buildSummary`). The AI only
  turns those already-correct numbers into conversation — it never does the
  arithmetic itself. In practice, LLMs aren't perfectly reliable about
  respecting that even when told to: the "✓ Spending updated" confirmation
  shown after logging something is deliberately code-generated from
  `buildSummary`, not AI-authored, specifically so the real totals are always
  visible even on a turn where the model's own prose gets the math wrong.
- **AI calls**: from the Insights tab, the browser calls Google's Gemini
  `generateContent` API directly, using the key you enter in the Account
  tab. Nothing passes through any server of ours, because there isn't one.
  The model can also call two tools that run locally against `storage.js`:
  `log_spending` (record a new transaction it heard about, in text or in an
  attached receipt/statement) and `update_last_spending` (amend the one
  most recently logged in the conversation, so a correction like "that was
  for medication" doesn't create a duplicate).

## Running it

Just open `index.html`, or serve the folder with any static file server:

```
npm start
```

(runs `npx serve .`). Then open the printed local URL.

## Deploying to GitHub Pages

1. Push this repo to GitHub.
2. In the repo's Settings → Pages, set the source to the `main` branch, root
   folder.
3. GitHub gives you a URL like `https://<user>.github.io/<repo>/` — that's it,
   no further config needed.

## Notes / where to take this next

- **Data doesn't sync across devices.** Since storage is per-browser
  `localStorage`, opening the page on your phone starts with an empty slate.
  If you want cross-device sync, that needs a real backend + database again
  (this repo used to have one — see git history for the Node/Express +
  JSON-file version).
- **The Gemini key is visible client-side.** Any static site that calls a
  paid API directly from the browser has to expose the key to that browser
  (visible in the Account tab, in `localStorage`, and in the Network tab
  when the call fires). That's an inherent trade-off of "no server," not a
  bug — just don't put a key you care about into a page other people can
  load with their own browser's devtools open.
- **Bank statement import**: the Spending tab can parse a bank CSV
  export and guess categories from the transaction description before you
  confirm the import — see `statementImport.js`'s `parseStatement`.
- **Correcting a logged transaction**: `update_last_spending` only knows
  about the single most recently chat-logged transaction *in the current
  page session* (tracked in memory in `gemini.js`, not persisted) — a
  correction has to come right after the original message, and reloading
  the page resets it.
- **Data model**: `remainingMonths` and `interestRate` on EMIs aren't used in
  the analysis yet, but they're there so a future version can suggest
  prepayment vs. spreading things out.
