const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

export function printableQuote(quote) {
  if (!quote || !["approved", "accepted", "declined"].includes(quote.status) || !quote.contactSnapshot || !Array.isArray(quote.lines) || !quote.lines.length) throw new Error("Only an approved quote with a customer snapshot can be printed.");
  if (!/^[A-Z]{3}$/.test(quote.currency) || !Number.isInteger(quote.fractionDigits) || quote.fractionDigits < 0 || quote.fractionDigits > 3) throw new Error("Invalid quote currency.");
  const money = (minor) => {
    if (!Number.isSafeInteger(minor) || minor < 0) throw new Error("Invalid quote amount.");
    const digits = quote.fractionDigits; const raw = String(minor).padStart(digits + 1, "0");
    return `${quote.currency} ${digits ? `${raw.slice(0, -digits)}.${raw.slice(-digits)}` : raw}`;
  };
  let total = 0;
  const rows = quote.lines.map((line) => {
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || !Number.isSafeInteger(line.unitMinor) || !Number.isSafeInteger(line.amountMinor) || line.unitMinor < 0 || line.amountMinor !== line.quantity * line.unitMinor) throw new Error("Invalid quote line amount.");
    total += line.amountMinor;
    if (!Number.isSafeInteger(total)) throw new Error("Invalid quote total.");
    return `<tr><td>${escapeHtml(line.description)}</td><td>${line.quantity}</td><td>${money(line.unitMinor)}</td><td>${money(line.amountMinor)}</td></tr>`;
  }).join("");
  if (total !== quote.totalMinor) throw new Error("Quote total does not match its lines.");
  const contact = quote.contactSnapshot;
  const seller = quote.sellerSnapshot;
  const sellerLines = seller ? [seller.businessName, seller.legalName && `Legal name: ${seller.legalName}`, seller.email, seller.phone, seller.address, [seller.city, seller.state, seller.postalCode, seller.country].filter(Boolean).join(", ")].filter(Boolean) : [];
  const sellerSection = sellerLines.length ? `<h2>Prepared by</h2><p>${sellerLines.map(escapeHtml).join("<br>")}</p>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(quote.title)}</title><style>body{font:16px system-ui,sans-serif;color:#17202a;max-width:850px;margin:2rem auto;padding:0 1rem}h1{margin-bottom:.3rem}table{width:100%;border-collapse:collapse;margin:2rem 0}th,td{text-align:left;padding:.65rem;border-bottom:1px solid #ccc}th:not(:first-child),td:not(:first-child){text-align:right}.total{text-align:right;font-weight:700}.terms{white-space:pre-wrap;overflow-wrap:anywhere}@media print{body{margin:0;padding:0}}</style></head><body><h1>${escapeHtml(quote.title)}</h1><p>Quotation</p>${sellerSection}<h2>Prepared for</h2><p>${[contact.name, contact.company, contact.email, contact.phone].filter(Boolean).map(escapeHtml).join("<br>")}</p>${quote.validUntil ? `<p>Valid until: ${escapeHtml(quote.validUntil.slice(0, 10))}</p>` : ""}<table><thead><tr><th>Description</th><th>Quantity</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table><p class="total">Total: ${money(quote.totalMinor)}</p><p>Taxes excluded</p><h2>Terms and exclusions</h2><p class="terms">${escapeHtml(quote.terms || "Not specified")}</p></body></html>`;
}
