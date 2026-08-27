# Dhana — Budget Advisor

Track income, EMIs, bills, and spending — and get an AI-generated read on what
to cut back on, based on your actual numbers.

## How it's built

- **Backend**: Node + Express. No database — each "table" (income, emis,
  bills, spending) is just a JSON file in `data/`, created automatically on
  first use.
- **Frontend**: plain HTML/CSS/JS, no framework. `public/index.html` +
  `public/app.js`.
- **Math vs AI split**: all totals, ratios, and month-over-month comparisons
  are computed in plain JS (`analysis.js`). The AI is only used to turn those
  already-correct numbers into a plain-language "here's what to cut"
  paragraph — it never does the arithmetic itself.

## Setup

1. Install dependencies:
   ```
   npm install
   ```

2. Set your Gemini API key as an environment variable:
   ```
   export GEMINI_API_KEY=AIza...
   ```
   (On Windows: `set GEMINI_API_KEY=AIza...`)

   Get a free key at https://aistudio.google.com/apikey if you don't have one.

3. Start the server:
   ```
   npm start
   ```

4. Open http://localhost:3000

## Notes / where to take this next

- **Storage**: JSON files are fine for one user on your own machine. If you
  want multiple users or to deploy this publicly, swap `storage.js` for a
  real database (SQLite is the easiest next step, then Postgres).
- **Model**: defaults to `gemini-3.5-flash`, which is plenty for turning
  numbers into a paragraph. Override with `GEMINI_MODEL=gemini-3.7-flash` as
  an env var if you want Google's newer flash model instead.
- **Auth**: there's none right now — anyone with access to the server can see
  and edit the data. Fine for local/personal use, not fine for a public
  deploy.
- **Bank statement import**: right now everything is entered manually. Since
  you've already built statement-parsing for other tools, that's the natural
  next feature — parse a PDF/CSV statement and auto-populate `spending`
  instead of typing each line.
- **Data model**: `remainingMonths` and `interestRate` on EMIs aren't used in
  the analysis yet, but they're there so a future version can suggest
  prepayment vs. spreading things out.
