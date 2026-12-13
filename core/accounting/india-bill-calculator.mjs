const MODES = new Set(["gst_tax_invoice", "bill_of_supply", "non_gst_invoice"]);
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const fail = (message) => { throw new Error(message); };
const whole = (value, label, { minimum = 0, maximum = Number.MAX_SAFE_INTEGER } = {}) => {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) fail(`${label} must be a valid whole number`);
  return value;
};
const boundedText = (value, label, maximum, required = true) => {
  if (typeof value !== "string" || (required && !value.trim()) || value.trim().length > maximum) fail(`${label} is invalid`);
  return value.trim();
};
const stateCode = (value, label) => {
  if (typeof value !== "string" || !/^(0[1-9]|[12][0-9]|3[0-8]|97)$/.test(value)) fail(`${label} must be a valid two-digit Indian state code`);
  return value;
};
const taxFor = (amountMinor, rateBasisPoints) => {
  const result = (BigInt(amountMinor) * BigInt(rateBasisPoints) + 5000n) / 10000n;
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) fail("Bill amount is too large");
  return Number(result);
};

export const validateGstin = (value) => typeof value === "string" && GSTIN.test(value.trim().toUpperCase());
export const validateIndianStateCode = (value) => typeof value === "string" && /^(0[1-9]|[12][0-9]|3[0-8]|97)$/.test(value);

export function calculateIndiaBill(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || !MODES.has(input.mode)) fail("Choose a supported bill mode");
  if (input.reverseCharge !== undefined && typeof input.reverseCharge !== "boolean") fail("Reverse charge choice is invalid");
  if (input.reverseCharge && input.mode !== "gst_tax_invoice") fail("Reverse charge is only available on a GST tax invoice");
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 100) fail("A bill requires 1 to 100 lines");
  const taxable = input.mode === "gst_tax_invoice";
  const supplierStateCode = taxable ? stateCode(input.supplierStateCode, "Supplier state") : null;
  const placeOfSupplyStateCode = taxable ? stateCode(input.placeOfSupplyStateCode, "Place of supply") : null;
  const interstate = taxable && supplierStateCode !== placeOfSupplyStateCode;
  const totals = { grossMinor: 0, discountMinor: 0, taxableMinor: 0, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, taxMinor: 0, totalMinor: 0 };
  const lines = input.lines.map((line) => {
    if (!line || typeof line !== "object" || Array.isArray(line)) fail("Bill line is invalid");
    const description = boundedText(line.description, "Line description", 200); const hsnSac = boundedText(line.hsnSac ?? "", "HSN/SAC", 20, taxable);
    const quantity = whole(line.quantity, "Quantity", { minimum: 1, maximum: 1000000 }); const unitMinor = whole(line.unitMinor, "Unit price");
    const grossMinor = quantity * unitMinor; if (!Number.isSafeInteger(grossMinor)) fail("Bill amount is too large");
    const discountMinor = whole(line.discountMinor ?? 0, "Line discount", { maximum: grossMinor }); if (discountMinor > grossMinor) fail("Line discount cannot exceed gross amount");
    const taxableMinor = grossMinor - discountMinor; const gstRateBasisPoints = taxable ? whole(line.gstRateBasisPoints, "GST rate", { maximum: 10000 }) : 0; const cessRateBasisPoints = taxable ? whole(line.cessRateBasisPoints ?? 0, "Cess rate", { maximum: 10000 }) : 0;
    const gstMinor = taxable && !input.reverseCharge ? taxFor(taxableMinor, gstRateBasisPoints) : 0; const cessMinor = taxable && !input.reverseCharge ? taxFor(taxableMinor, cessRateBasisPoints) : 0;
    const igstMinor = interstate ? gstMinor : 0; const cgstMinor = taxable && !interstate ? Math.floor(gstMinor / 2) : 0; const sgstMinor = taxable && !interstate ? gstMinor - cgstMinor : 0; const totalMinor = taxableMinor + gstMinor + cessMinor;
    const normalized = { description, hsnSac, quantity, unitMinor, grossMinor, discountMinor, taxableMinor, gstRateBasisPoints, cgstMinor, sgstMinor, igstMinor, cessMinor, totalMinor };
    for (const key of ["grossMinor", "discountMinor", "taxableMinor", "cgstMinor", "sgstMinor", "igstMinor", "cessMinor", "totalMinor"]) { totals[key] += normalized[key]; if (!Number.isSafeInteger(totals[key])) fail("Bill total is too large"); }
    return normalized;
  });
  totals.taxMinor = totals.cgstMinor + totals.sgstMinor + totals.igstMinor + totals.cessMinor;
  return { mode: input.mode, reverseCharge: input.reverseCharge === true, supplierStateCode, placeOfSupplyStateCode, interstate, lines, totals };
}
