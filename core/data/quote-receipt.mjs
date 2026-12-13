import { createHash } from "node:crypto";

// Preserve this exact field order for compatibility with existing receipts.
export function quoteReceiptHash(quote) {
  return createHash("sha256").update(JSON.stringify({ title: quote.title, lines: quote.lines, currency: quote.currency, totalMinor: quote.totalMinor, terms: quote.terms, validUntil: quote.validUntil, contact: quote.contactSnapshot, leadId: quote.leadId ?? null, ...(quote.sellerSnapshot ? { seller: quote.sellerSnapshot } : {}) })).digest("hex");
}
