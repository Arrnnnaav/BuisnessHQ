export const accountingCurrencyDigits = (currency) => new Intl.NumberFormat(undefined, { style: "currency", currency }).resolvedOptions().maximumFractionDigits;

export function parseAccountingAmount(value, currency) {
  const digits = accountingCurrencyDigits(currency);
  const pattern = digits === 0 ? /^(\d+)$/ : new RegExp(`^(\\d+)(?:\\.(\\d{1,${digits}}))?$`);
  const match = String(value).trim().match(pattern);
  if (!match) throw new Error(`Enter an amount with no more than ${digits} decimal places.`);
  const amount = Number(match[1]) * (10 ** digits) + Number((match[2] ?? "").padEnd(digits, "0"));
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Enter a positive amount within the supported range.");
  return amount;
}

export function formatAccountingMoney(minor, currency) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(minor / (10 ** accountingCurrencyDigits(currency)));
}
