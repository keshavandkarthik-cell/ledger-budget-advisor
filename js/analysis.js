// analysis.js — all the plain math happens here BEFORE we call the AI.
// The AI's job is just to turn numbers we've already computed into a
// clear "here's what to cut" message - it should not be doing the
// arithmetic (or the date math) itself.

function monthKey(dateStr) {
  const d = dateStr ? new Date(dateStr) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function sum(items) {
  return items.reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
}

export function buildSummary({ income, emis, bills, spending }) {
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
// message sent (see gemini.js's callGeminiChat), so if the user edits
// their budget mid-conversation, the very next reply sees the updated
// numbers - the model is only ever asked to talk about numbers we hand
// it, never to calculate anything itself.
export function buildBudgetContext(summary, currencySymbol = "₹") {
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

  // The model has no ground truth for "today" on its own - without this,
  // it can't reliably resolve "today"/"yesterday" in things the user says
  // into an actual YYYY-MM-DD for log_spending, and was observed silently
  // omitting the date entirely instead (which then defaults to whatever
  // day the entry happens to be logged on - wrong the moment "yesterday"
  // crosses a month boundary).
  const todayIso = new Date().toISOString().slice(0, 10);

  return `You are a blunt but kind personal finance assistant, chatting with the user about their own budget. Use ONLY the numbers below as ground truth - they are already computed, so never redo the arithmetic yourself or guess at numbers not given here. Be specific and reference actual numbers. Do not give investment or stock advice. Keep replies conversational and reasonably concise (a few sentences, unless the user asks for more detail); short bullet points are fine for listing multiple items, but avoid headers. It's fine to ask the user a clarifying question if that would genuinely help.

TODAY'S DATE: ${todayIso} (YYYY-MM-DD). Use this to resolve relative dates like "today", "yesterday", or "last Tuesday" into an actual date for log_spending.

If the user tells you about money they spent - in text, or in an attached receipt/photo/document - call log_spending to record it so it shows up in their Spending tab. Only log amounts they actually stated or that are clearly shown in an attachment; never invent one. The numbers below already include everything logged so far, so don't re-log something already reflected in them just because it comes up again in conversation.

If the user is instead correcting, categorizing, or adding detail to something you JUST logged in this conversation (e.g. you logged an "uncategorized" expense and they now say what it was for) - call update_last_spending, NOT log_spending. Calling log_spending again for the same expense creates a duplicate and double-counts it.

After a log_spending or update_last_spending call, the numbers you're given above have ALREADY been updated to reflect it. When confirming, read "Total spending this month" and "Leftover after fixed costs and spending" directly from those numbers - do not add or recompute anything yourself, that would double-count it.

The numbers above are computed fresh, right now, for this reply. If a total you stated earlier in this conversation conflicts with them, the numbers above are correct - restate them plainly rather than repeating or building on an older figure.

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
