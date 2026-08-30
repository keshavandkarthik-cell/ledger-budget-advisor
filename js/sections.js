// sections.js — the CRUD tabs that all follow the same shape: a form, a
// list, a running total. Income, EMIs, Bills, Spending all go through
// here instead of four near-duplicate blocks.

import { readAll, insert, remove } from "./storage.js";
import { currencySymbol } from "./state.js";

const SECTIONS = [
  { name: "income", listId: "income-list", totalId: "income-total", formId: "income-form" },
  { name: "emis", listId: "emi-list", totalId: "emi-total", formId: "emi-form" },
  { name: "bills", listId: "bill-list", totalId: "bill-total", formId: "bill-form" },
  { name: "spending", listId: "spending-list", totalId: "spending-total", formId: "spending-form" },
];

function itemLabel(name, item) {
  if (name === "income") return `${item.name} — ${currencySymbol}${item.amount}/mo`;
  if (name === "emis")
    return `${item.name} — ${currencySymbol}${item.amount}/mo${
      item.remainingMonths != null ? ` · ${item.remainingMonths} mo left` : ""
    }${item.interestRate != null ? ` · ${item.interestRate}%` : ""}`;
  if (name === "bills") return `${item.name} — ${currencySymbol}${item.amount}/mo`;
  if (name === "spending")
    return `${item.category} — ${currencySymbol}${item.amount}${item.note ? ` · ${item.note}` : ""}${
      item.date ? ` · ${item.date}` : ""
    }`;
  return JSON.stringify(item);
}

export function loadSection({ name, listId, totalId }) {
  const items = readAll(name);
  const list = document.getElementById(listId);
  list.innerHTML = "";

  let total = 0;
  for (const item of items) {
    total += Number(item.amount) || 0;
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = itemLabel(name, item);

    const del = document.createElement("button");
    del.textContent = "remove";
    del.addEventListener("click", () => {
      remove(name, item.id);
      loadSection({ name, listId, totalId });
    });

    li.appendChild(span);
    li.appendChild(del);
    list.appendChild(li);
  }

  document.getElementById(totalId).textContent = `${currencySymbol}${total.toFixed(0)}`;
}

function wireForm({ name, formId, listId, totalId }) {
  const form = document.getElementById(formId);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const formData = new FormData(form);
    const payload = {};
    for (const [key, value] of formData.entries()) {
      if (value === "") continue;
      payload[key] = key === "amount" || key === "remainingMonths" || key === "interestRate"
        ? Number(value)
        : value;
    }
    insert(name, payload);
    form.reset();
    loadSection({ name, listId, totalId });
  });
}

export function loadAll() {
  // Each section renders independently - one bad section's data must
  // never stop forEach partway through and leave the rest unrendered.
  SECTIONS.forEach((section) => {
    try {
      loadSection(section);
    } catch (err) {
      console.error(`Failed to load section "${section.name}"`, err);
    }
  });
}

export function initSections() {
  SECTIONS.forEach(wireForm);
}
