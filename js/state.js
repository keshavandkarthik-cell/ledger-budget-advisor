// state.js — the one bit of state genuinely shared across modules: the
// active currency symbol. Exported as a live binding, so every module
// that imports `currencySymbol` sees updates made via setCurrencySymbol()
// without needing a getter call.

export let currencySymbol = "₹"; // pre-load default, until settings load

export function setCurrencySymbol(symbol) {
  currencySymbol = symbol;
}
