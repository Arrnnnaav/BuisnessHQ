const currencies = new Set(Intl.supportedValuesOf("currency"));
export function currencyDigits(currency) {
  if (typeof currency !== "string" || !currencies.has(currency)) throw new Error("Choose a supported currency code");
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
}
export function quoteLines(lines, currency) {
  const digits = currencyDigits(currency); const factor = 10 ** digits;
  if (!Array.isArray(lines) || !lines.length || lines.length > 100) throw new Error("A quote requires 1 to 100 lines");
  let totalMinor = 0;
  const normalized = lines.map((line) => {
    if (!line || typeof line.description !== "string" || !line.description.trim() || line.description.length > 200) throw new Error("Each line needs a description");
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000000) throw new Error("Quantity must be a whole number from 1 to 1000000");
    if (typeof line.unitPrice !== "string" || !/^\d{1,12}(\.\d{1,3})?$/.test(line.unitPrice)) throw new Error("Use a nonnegative decimal unit price");
    const [whole, fraction = ""] = line.unitPrice.split(".");
    if (fraction.length > digits) throw new Error(`Currency ${currency} supports ${digits} decimal places`);
    const unitMinor = Number(whole) * factor + Number(fraction.padEnd(digits, "0"));
    const amountMinor = unitMinor * line.quantity; totalMinor += amountMinor;
    if (!Number.isSafeInteger(amountMinor) || !Number.isSafeInteger(totalMinor)) throw new Error("Quote amount is too large");
    return { description: line.description.trim(), quantity: line.quantity, unitPrice: line.unitPrice, unitMinor, amountMinor };
  });
  return { lines: normalized, totalMinor, currency, fractionDigits: digits };
}
