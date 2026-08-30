// statementImportUi.js — the Spending tab's "upload a CSV, review a
// preview table, confirm" flow. Parsing lives in statementImport.js;
// this is just the DOM wiring around it.

import { parseStatement } from "./statementImport.js";
import { insert } from "./storage.js";
import { loadSection } from "./sections.js";

export function initStatementImport() {
  const statementFile = document.getElementById("statement-file");
  const importError = document.getElementById("import-error");
  const importPreview = document.getElementById("import-preview");
  const importRows = document.getElementById("import-rows");
  const importConfirmBtn = document.getElementById("import-confirm-btn");

  function showImportError(message) {
    importError.textContent = message;
    importError.hidden = false;
    importPreview.hidden = true;
  }

  function renderImportRows(transactions) {
    importRows.innerHTML = "";

    transactions.forEach((tx) => {
      const tr = document.createElement("tr");

      const checkCell = document.createElement("td");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = true;
      checkCell.appendChild(check);

      const dateCell = document.createElement("td");
      const dateInput = document.createElement("input");
      dateInput.type = "date";
      dateInput.value = tx.date || "";
      dateInput.dataset.field = "date";
      dateCell.appendChild(dateInput);

      const noteCell = document.createElement("td");
      const noteInput = document.createElement("input");
      noteInput.type = "text";
      noteInput.value = tx.note || "";
      noteInput.dataset.field = "note";
      noteCell.appendChild(noteInput);

      const categoryCell = document.createElement("td");
      const categoryInput = document.createElement("input");
      categoryInput.type = "text";
      categoryInput.value = tx.category || "uncategorized";
      categoryInput.dataset.field = "category";
      categoryCell.appendChild(categoryInput);

      const amountCell = document.createElement("td");
      const amountInput = document.createElement("input");
      amountInput.type = "number";
      amountInput.min = "0";
      amountInput.step = "0.01";
      amountInput.value = tx.amount;
      amountInput.dataset.field = "amount";
      amountCell.appendChild(amountInput);

      tr.appendChild(checkCell);
      tr.appendChild(dateCell);
      tr.appendChild(noteCell);
      tr.appendChild(categoryCell);
      tr.appendChild(amountCell);
      importRows.appendChild(tr);
    });

    importError.hidden = true;
    importPreview.hidden = false;
  }

  statementFile.addEventListener("change", async () => {
    const file = statementFile.files[0];
    if (!file) return;

    importError.hidden = true;
    importPreview.hidden = true;

    try {
      const csv = await file.text();
      const { transactions, unmapped } = parseStatement(csv);

      if (unmapped) {
        showImportError(
          "Couldn't recognize this statement's columns. Expected a date, description, and debit/amount column."
        );
        return;
      }

      if (transactions.length === 0) {
        showImportError("No spending transactions found in that file.");
        return;
      }

      renderImportRows(transactions);
    } catch (err) {
      showImportError(err.message);
    }
  });

  importConfirmBtn.addEventListener("click", () => {
    const rows = Array.from(importRows.querySelectorAll("tr"));
    const items = [];

    for (const row of rows) {
      const checked = row.querySelector('input[type="checkbox"]').checked;
      if (!checked) continue;

      const item = {};
      row.querySelectorAll("input[data-field]").forEach((input) => {
        item[input.dataset.field] =
          input.dataset.field === "amount" ? Number(input.value) : input.value;
      });
      if (item.amount > 0) items.push(item);
    }

    if (items.length === 0) {
      showImportError("Select at least one transaction to import.");
      return;
    }

    for (const item of items) {
      insert("spending", {
        category: item.category || "uncategorized",
        amount: Number(item.amount),
        note: item.note || "",
        date: item.date || undefined,
        source: "import",
      });
    }

    importPreview.hidden = true;
    statementFile.value = "";
    loadSection({ name: "spending", listId: "spending-list", totalId: "spending-total" });
  });
}
