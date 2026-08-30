// main.js — the one entry point index.html loads (type="module"), which
// pulls in and wires up every feature. Modules, one per concern:
//
//   state.js             shared currencySymbol (a live binding)
//   storage.js           localStorage-backed CRUD + settings
//   currencies.js        supported currency list
//   analysis.js          budget math + the AI's system instruction
//   statementImport.js   bank statement CSV parsing
//   gemini.js            the Gemini API call (chat + tool calling)
//   sections.js          Income/EMIs/Bills/Spending tabs
//   tabs.js              top nav switching
//   statementImportUi.js Spending tab's CSV upload/preview flow
//   settingsUi.js        Account tab
//   chat.js              Insights tab

import { initTabs } from "./tabs.js";
import { initSections, loadAll } from "./sections.js";
import { initStatementImport } from "./statementImportUi.js";
import { initSettingsUi, refreshAccountUi } from "./settingsUi.js";
import { initChat } from "./chat.js";

initTabs();
initSections();
initStatementImport();
initSettingsUi();
initChat();

// Currency has to be known before totals are rendered, so settings load
// first. Wrapped defensively: one unexpected value in settings (e.g.
// corrupted localStorage) must never stop loadAll() from running -
// otherwise every section silently stays empty on load.
try {
  refreshAccountUi();
} catch (err) {
  console.error("Failed to load settings, falling back to defaults", err);
}
loadAll();
