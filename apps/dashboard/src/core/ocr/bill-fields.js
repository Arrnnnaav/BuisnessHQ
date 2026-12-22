// Finds the bill details in recognised text. Everything here is a suggestion for the owner to
// check: a field that is unclear is left out rather than guessed.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DATE = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b|\b(\d{1,2})[\s/.-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/.,-]*(\d{4}|\d{2})\b/i;
const MONEY = /\d[\d,]*(?:\.\d{1,2})?(?![\d.,]*\s*%)(?![\d,.])/g;

function toDate(match, dayFirst) {
  if (!match) return null;
  let year; let month; let day;
  if (match[1]) [year, month, day] = [match[1], match[2], match[3]].map(Number);
  else if (match[8]) [day, month, year] = [Number(match[7]), MONTHS.indexOf(match[8].toLowerCase()) + 1, Number(match[9])];
  else { [day, month] = dayFirst ? [Number(match[4]), Number(match[5])] : [Number(match[5]), Number(match[4])]; year = Number(match[6]); }
  if (year < 100) year += 2000;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
}

// The last GSTIN character is a checksum, so a misread number is caught here.
export function validGstin(value) {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(value)) return false;
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const sum = [...value.slice(0, 14)].reduce((total, character, index) => { const product = alphabet.indexOf(character) * (index % 2 ? 2 : 1); return total + Math.floor(product / 36) + (product % 36); }, 0);
  return alphabet[(36 - (sum % 36)) % 36] === value[14];
}

const lastMoney = (text) => { const found = text.match(MONEY)?.at(-1); return found ? found.replaceAll(",", "") : null; };

export function billFields(lines, { dayFirst = true, ownGstin = "" } = {}) {
  const rows = lines.map((line) => line.normalize("NFKC").replace(/\s+/g, " ").trim()).filter(Boolean);
  const fields = {};

  const gstin = rows.flatMap((row) => row.toUpperCase().match(/\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]/g) ?? []).find((value) => validGstin(value) && value !== ownGstin);
  if (gstin) fields.gstin = gstin;

  for (const row of rows) {
    const match = row.match(/\b(?:invoice|inv|bi[l1I]{2}|receipt|voucher)\.?\s*(?:number|num|no(?![a-z])|#)\.?\s*[:#-]*\s*([A-Z0-9][A-Z0-9/-]*)/i);
    if (match && /\d/.test(match[1])) { fields.invoiceReference = match[1]; break; }
  }

  for (const row of rows) {
    const due = row.search(/\b(?:due|pay(?:ment)? by)\b/i);
    if (due >= 0) fields.dueDate ??= toDate(row.slice(due).match(DATE), dayFirst) ?? undefined;
    const before = due >= 0 ? row.slice(0, due) : row;
    fields.issueDate ??= toDate(before.match(DATE), dayFirst) ?? undefined;
  }

  const total = (pattern) => rows.filter((row) => pattern.test(row) && !/sub\s*-?total|taxable|total\s*(?:qty|quantity|items|tax|gst|discount|savings)|before tax/i.test(row)).map(lastMoney).filter(Boolean).at(-1);
  const amount = total(/grand\s*total|amount\s*(?:payable|due)|net\s*(?:payable|amount)|total\s*(?:amount|payable|due)|balance\s*due/i) ?? total(/\btotal/i);
  if (amount && Number(amount) > 0) fields.amount = amount;

  // CGST, SGST/UTGST and IGST may share a row or repeat in a summary table: keep one of each.
  const taxes = {};
  for (const row of rows) for (const [part, kind] of row.matchAll(/\b([CSI]|UT)GST\b.*?(?=\b(?:[CSI]|UT)GST\b|$)/gi)) {
    const value = Number(lastMoney(part) ?? 0); const key = kind.toUpperCase(); if (value > (taxes[key] ?? 0)) taxes[key] = value;
  }
  const tax = Object.values(taxes).reduce((sum, value) => sum + value, 0);
  if (tax > 0 && fields.amount && tax < Number(fields.amount) / 2) fields.tax = tax.toFixed(2);

  const name = rows.slice(0, 5).find((row) => /[A-Za-z]{3}/.test(row) && !/invoice|receipt|gstin|original|duplicate|cash memo|total|\bbill\b|\bdate\b|\bphone\b|\btel\b/i.test(row));
  if (name) fields.supplierName = name.slice(0, 200);
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}
