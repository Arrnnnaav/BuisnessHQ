import { currencyDigits } from "../data/quote-money.mjs";
import { gstStateName } from "./gst-states.mjs";
import { upiPayBlock } from "./upi-qr.mjs";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

export function printableInvoice({ invoice, payments = [], credits = [], upi } = {}) {
  if (!invoice || invoice.status === "pending_post" || !invoice.ledgerJournalId || !Array.isArray(invoice.lines) || !invoice.lines.length) throw new Error("Only a posted invoice can be printed");
  const digits = currencyDigits(invoice.currency); const factor = 10 ** digits;
  const money = (minor) => {
    if (!Number.isSafeInteger(minor) || minor < 0) throw new Error("Invalid invoice amount");
    const whole = Math.floor(minor / factor); const fraction = String(minor % factor).padStart(digits, "0");
    return `${invoice.currency} ${whole}${digits ? `.${fraction}` : ""}`;
  };
  let total = 0;
  const rows = invoice.lines.map((line) => {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || !Number.isSafeInteger(line.unitMinor) || line.unitMinor < 0 || !Number.isSafeInteger(line.amountMinor) || line.amountMinor !== line.quantity * line.unitMinor) throw new Error("Invalid invoice line amount");
    total += line.amountMinor; if (!Number.isSafeInteger(total)) throw new Error("Invalid invoice total");
    return `<tr><td>${escapeHtml(line.description)}</td><td>${line.quantity}</td><td>${money(line.unitMinor)}</td><td>${money(line.amountMinor)}</td></tr>`;
  }).join("");
  const tax = invoice.tax ?? null;
  if (total !== (tax ? tax.taxableMinor : invoice.totalMinor)) throw new Error("Invoice total does not match its lines");
  if (tax && tax.taxableMinor + tax.cgstMinor + tax.sgstMinor + tax.igstMinor !== invoice.totalMinor) throw new Error("Invoice tax does not match its total");
  const percent = (basisPoints) => `${basisPoints / 100}%`;
  const taxRows = tax ? `<p><span>Taxable value</span><span>${money(tax.taxableMinor)}</span></p>${tax.cgstMinor ? `<p><span>CGST ${percent(tax.rateBasisPoints / 2)}</span><span>${money(tax.cgstMinor)}</span></p><p><span>SGST ${percent(tax.rateBasisPoints / 2)}</span><span>${money(tax.sgstMinor)}</span></p>` : ""}${tax.igstMinor ? `<p><span>IGST ${percent(tax.rateBasisPoints)}</span><span>${money(tax.igstMinor)}</span></p>` : ""}` : "";
  const taxDetails = tax ? `<p>${tax.supplierGstin ? `Seller GSTIN ${escapeHtml(tax.supplierGstin)}<br>` : ""}Place of supply: ${escapeHtml(`${tax.placeOfSupplyStateCode}-${gstStateName(tax.placeOfSupplyStateCode)}`.replace(/-$/, ""))}${tax.hsnSac ? `<br>HSN/SAC ${escapeHtml(tax.hsnSac)}` : ""}</p>` : "";
  const party = (record) => Object.values(record ?? {}).filter(Boolean).map(escapeHtml).join("<br>");
  const postedPayments = payments.filter((item) => item.status === "posted" && item.reversal?.status !== "posted").reduce((sum, item) => sum + item.amountMinor, 0);
  const postedCredits = credits.filter((item) => item.status === "posted" && item.reversal?.status !== "posted").reduce((sum, item) => sum + item.amountMinor, 0);
  if (invoice.totalMinor - postedPayments - postedCredits !== invoice.outstandingMinor) throw new Error("Invoice balance does not match its settlements");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(invoice.number)}</title><style>body{font:16px system-ui,sans-serif;color:#17202a;max-width:850px;margin:2rem auto;padding:0 1rem}header{display:flex;justify-content:space-between;gap:2rem}table{width:100%;border-collapse:collapse;margin:2rem 0}th,td{text-align:left;padding:.65rem;border-bottom:1px solid #ccc}th:not(:first-child),td:not(:first-child){text-align:right}.summary{margin-left:auto;max-width:360px}.summary p{display:flex;justify-content:space-between;gap:2rem}.balance{font-weight:700;font-size:1.1rem}@media(max-width:600px){header{display:block}}@media print{body{margin:0;padding:0}}</style></head><body><header><div><h1>${tax ? "Tax invoice" : "Invoice"} ${escapeHtml(invoice.number)}</h1><p>Issued ${escapeHtml(invoice.issueDate)}<br>Due ${escapeHtml(invoice.dueDate)}</p></div><div><h2>From</h2><p>${party(invoice.sellerSnapshot)}</p></div></header><h2>Bill to</h2><p>${party(invoice.customerSnapshot)}</p>${taxDetails}<table><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table><section class="summary">${taxRows}<p><span>Total</span><span>${money(invoice.totalMinor)}</span></p><p><span>Payments</span><span>${money(postedPayments)}</span></p><p><span>Credits</span><span>${money(postedCredits)}</span></p><p class="balance"><span>Amount due</span><span>${money(invoice.outstandingMinor)}</span></p></section>${upiPayBlock({ profile: upi, currency: invoice.currency, amountMinor: invoice.outstandingMinor, reference: invoice.number })}<p>Payment processing and tax filing are not provided by BusinessOS. This document records owner-entered amounts.${tax ? " It carries no e-invoice IRN or signed QR code; check with your accountant whether your business must generate one." : ""}</p></body></html>`;
}
