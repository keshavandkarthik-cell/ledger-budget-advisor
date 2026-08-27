// analysis.js
// All the plain math happens here BEFORE we call the AI.
// The AI's job is just to turn numbers we've already computed into
// a clear "here's what to cut" message - it should not be doing the arithmetic.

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

  // Group this month's spending by category
  const categoryTotals = {};
  for (const s of spendingThisMonth) {
    const cat = s.category || "uncategorized";
    categoryTotals[cat] = (categoryTotals[cat] || 0) + Number(s.amount || 0);
  }

  // Group last month's spending by category, for comparison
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
        : null, // null = no baseline yet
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

function buildAnalysisPrompt(summary, currencySymbol = "₹") {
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

  return `You are a blunt but kind personal finance assistant. Look at this person's real monthly numbers and tell them, in plain conversational language, what they can realistically cut back on. Be specific and reference actual numbers. Prioritize the ONE or TWO highest-leverage changes rather than listing everything. If something looks fine, say so briefly instead of inventing problems. Do not give investment or stock advice. Keep it under 180 words.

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

Write your response directly to the person, second person ("you"), no headers or bullet lists - just a short, clear paragraph or two.`;
}

module.exports = { buildSummary, buildAnalysisPrompt };
