// Format integer minor units without converting the total to an imprecise float.
export function formatQuoteAmount(quote, locale) {
  const { totalMinor, fractionDigits, currency } = quote;
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0 || !Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 3) throw new Error("Invalid quote amount");
  const factor = 10n ** BigInt(fractionDigits);
  const amount = BigInt(totalMinor);
  const formatter = new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
  const fraction = fractionDigits ? new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: fractionDigits, maximumFractionDigits: 0 }).format(amount % factor) : "";
  return formatter.formatToParts(amount / factor).map((part) => part.type === "fraction" ? fraction : part.value).join("");
}
