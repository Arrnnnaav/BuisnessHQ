// Rupee amounts read in lakhs and crores (₹23,39,500.00), whatever the computer's language.
export const moneyLocale = (currency) => currency === "INR" ? "en-IN" : undefined;
export const accountingCurrencyDigits = (currency) => new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits;

export function parseAccountingAmount(value, currency) {
  const digits = accountingCurrencyDigits(currency);
  const pattern = digits === 0 ? /^(\d+)$/ : new RegExp(`^(\\d+)(?:\\.(\\d{1,${digits}}))?$`);
  // Accept digit grouping the owner types out of habit: 8,50,000 or 850,000.
  const match = String(value).trim().replace(/(\d)[,\s](?=\d)/g, "$1").match(pattern);
  if (!match) throw new Error(digits ? `Enter an amount like 1250.50 (numbers only, up to ${digits} decimal places).` : "Enter a whole amount, numbers only.");
  const amount = Number(match[1]) * (10 ** digits) + Number((match[2] ?? "").padEnd(digits, "0"));
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Enter a positive amount within the supported range.");
  return amount;
}

export function formatAccountingMoney(minor, currency) {
  return new Intl.NumberFormat(moneyLocale(currency), { style: "currency", currency }).format(minor / (10 ** accountingCurrencyDigits(currency)));
}
