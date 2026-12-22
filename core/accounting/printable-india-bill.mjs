import { gstStateName } from "./gst-states.mjs";
import { upiPayBlock } from "./upi-qr.mjs";
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
const ones = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];
const underThousand = (number) => {
  const words = [];
  if (number >= 100) {
    words.push(`${ones[Math.floor(number / 100)]} hundred`);
    number %= 100;
  }
  if (number >= 20) {
    words.push(tens[Math.floor(number / 10)]);
    if (number % 10) words.push(ones[number % 10]);
  } else if (number) words.push(ones[number]);
  return words.join(" ");
};
const integerWords = (number) => {
  if (number === 0) return "zero";
  const parts = [];
  for (const [value, name] of [
    [10000000, "crore"],
    [100000, "lakh"],
    [1000, "thousand"],
  ])
    if (number >= value) {
      parts.push(`${integerWords(Math.floor(number / value))} ${name}`);
      number %= value;
    }
  if (number) parts.push(underThousand(number));
  return parts.join(" ");
};
export const inrWords = (minor) => {
  if (!Number.isSafeInteger(minor) || minor < 0)
    throw new Error("Invalid INR amount");
  const rupees = Math.floor(minor / 100),
    paise = minor % 100;
  return `${integerWords(rupees)} rupees${paise ? ` and ${integerWords(paise)} paise` : ""} only`;
};

export function printableIndiaBill(sale, { upi } = {}) {
  if (!sale || sale.status !== "issued" || !sale.ledgerJournalId)
    throw new Error("Only an issued bill can be printed");
  const gst = sale.mode === "gst_tax_invoice";
  const money = (minor) => `₹${(minor / 100).toFixed(2)}`;
  const rows = sale.lines
    .map(
      (line) =>
        `<tr><td>${escape(line.description)}</td><td>${escape(line.hsnSac || "—")}</td><td>${line.quantity}</td><td>${money(line.unitMinor)}</td><td>${money(line.taxableMinor)}</td><td>${line.gstRateBasisPoints / 100}%</td><td>${money(line.cgstMinor)}</td><td>${money(line.sgstMinor)}</td><td>${money(line.igstMinor)}</td><td>${money(line.totalMinor)}</td></tr>`,
    )
    .join("");
  const supplier = sale.supplierSnapshot,
    buyer = sale.customerSnapshot;
  const title = gst
    ? "Tax Invoice"
    : sale.mode === "bill_of_supply"
      ? "Bill of Supply"
      : "Invoice";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'"><title>${escape(sale.number)}</title><style>body{font:14px system-ui,sans-serif;max-width:1100px;margin:24px auto;color:#17202a}header,.parties,.totals{display:flex;justify-content:space-between;gap:24px}.box{border:1px solid #aaa;padding:12px;flex:1}table{width:100%;border-collapse:collapse;margin:20px 0}th,td{border:1px solid #bbb;padding:7px;text-align:right}th:first-child,td:first-child{text-align:left}.totals{justify-content:flex-end}.totals div{min-width:320px}p{overflow-wrap:anywhere}@media print{body{margin:0}}</style></head><body><header><div><h1>${title}</h1><strong>${escape(supplier.legalName)}</strong><p>${escape(supplier.address)}<br>${supplier.gstin ? `GSTIN: ${escape(supplier.gstin)}<br>` : ""}State code: ${escape(supplier.stateCode)}<br>${escape(supplier.phone)} ${escape(supplier.email)}</p></div><div><p><strong>Invoice:</strong> ${escape(sale.number)}<br><strong>Date:</strong> ${escape(sale.issueDate)}<br><strong>Place of supply:</strong> ${escape(sale.placeOfSupplyStateCode ? `${sale.placeOfSupplyStateCode}-${gstStateName(sale.placeOfSupplyStateCode)}`.replace(/-$/, "") : "Not applicable")}<br><strong>Reverse charge:</strong> ${sale.reverseCharge ? "Yes" : "No"}</p></div></header><section class="parties"><div class="box"><strong>Bill to</strong><p>${escape(buyer.name)}<br>${escape(buyer.address)}<br>${buyer.gstin ? `GSTIN: ${escape(buyer.gstin)}<br>` : ""}${buyer.stateCode ? `State code: ${escape(buyer.stateCode)}` : ""}</p></div></section><table><thead><tr><th>Description</th><th>HSN/SAC</th><th>Qty</th><th>Rate</th><th>Taxable</th><th>GST</th><th>CGST</th><th>SGST</th><th>IGST</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table><section class="totals"><div><p>Taxable value: <strong>${money(sale.totals.taxableMinor)}</strong><br>CGST: ${money(sale.totals.cgstMinor)}<br>SGST: ${money(sale.totals.sgstMinor)}<br>IGST: ${money(sale.totals.igstMinor)}<br>Cess: ${money(sale.totals.cessMinor)}<br>Total: <strong>${money(sale.totals.totalMinor)}</strong></p><p><strong>Amount in words:</strong> ${escape(inrWords(sale.totals.totalMinor))}</p></div></section>${upiPayBlock({ profile: upi, currency: "INR", amountMinor: sale.outstandingMinor, reference: sale.number })}<p>${escape(sale.notes)}</p><p><strong>For ${escape(supplier.legalName)}</strong><br><br>Authorised signatory</p><small>This locally generated record is not an IRP acknowledgement and contains no government IRN or signed QR code unless separately imported from an authorised provider.</small></body></html>`;
}
