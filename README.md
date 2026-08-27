# Ledger — Budget Advisor

Track income, EMIs, bills, and spending — and get an AI-generated read on what
to cut back on, based on your actual numbers.

Fully static — no server, no database, no build step. Runs on GitHub Pages.

## How it's built

- **Everything runs in the browser**: plain HTML/CSS/JS, no framework, no
  build step. `index.html` + `app.js` + `data.js`.
- **Storage**: `localStorage`, in this browser, on this device. There's no
  server and nothing is synced — data lives wherever you open the page.
- **Math vs AI split**: all totals, ratios, and month-over-month comparisons
  are computed in plain JS (`data.js`, the `buildSummary`/`buildAnalysisPrompt`
  functions). The AI is only used to turn those already-correct numbers into
  a plain-language "here's what to cut" paragraph — it never does the
  arithmetic itself.
- **AI calls**: when you press "Analyze my budget", the browser calls
  Google's Gemini `generateContent` API directly, using the key you enter in
  the Account tab. The key is stored in `localStorage` and sent straight to
  Google — nothing passes through any server of ours, because there isn't
  one.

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
- **Bank statement import**: the Spending tab can parse a bank/UPI CSV
  export and guess categories from the transaction description before you
  confirm the import — see `data.js`'s `parseStatement`.
- **Data model**: `remainingMonths` and `interestRate` on EMIs aren't used in
  the analysis yet, but they're there so a future version can suggest
  prepayment vs. spreading things out.
