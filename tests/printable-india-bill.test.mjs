import assert from "node:assert/strict";
import test from "node:test";
import { inrWords, printableIndiaBill } from "../core/accounting/printable-india-bill.mjs";

test("prints an escaped GST bill with Rule 46 identity and tax fields", () => {
  const sale = { number: "B26-27/000001", issueDate: "2026-04-02", mode: "gst_tax_invoice", status: "issued", ledgerJournalId: "j1", placeOfSupplyStateCode: "27", supplierSnapshot: { legalName: "Seller <Ltd>", address: "Mumbai", gstin: "27AAPFU0939F1ZV", stateCode: "27", phone: "", email: "" }, customerSnapshot: { name: "Buyer & Co", address: "Pune", gstin: "27AAPFU0939F1ZV", stateCode: "27" }, lines: [{ description: "Work <script>", hsnSac: "9983", quantity: 1, unitMinor: 19000, taxableMinor: 19000, gstRateBasisPoints: 1800, cgstMinor: 1710, sgstMinor: 1710, igstMinor: 0, totalMinor: 22420 }], totals: { taxableMinor: 19000, cgstMinor: 1710, sgstMinor: 1710, igstMinor: 0, cessMinor: 0, totalMinor: 22420 }, notes: "Thank you" };
  const html = printableIndiaBill(sale); assert.match(html, /Tax Invoice/); assert.match(html, /GSTIN: 27AAPFU0939F1ZV/); assert.match(html, /Buyer &amp; Co/); assert.doesNotMatch(html, /<script>/); assert.match(html, /two hundred twenty four rupees and twenty paise only/); assert.match(html, /not an IRP acknowledgement/);
});

test("formats Indian amount words and refuses pending bills", () => { assert.equal(inrWords(123456789), "twelve lakh thirty four thousand five hundred sixty seven rupees and eighty nine paise only"); assert.throws(() => printableIndiaBill({ status: "pending_post" }), /issued/); });

test("prints the persisted reverse-charge declaration", () => {
  const sale = { number: "B1", issueDate: "2026-11-27", mode: "gst_tax_invoice", reverseCharge: true, status: "issued", ledgerJournalId: "j1", placeOfSupplyStateCode: "29", supplierSnapshot: { legalName: "Seller", address: "Mumbai", gstin: "27AAPFU0939F1ZV", stateCode: "27", phone: "", email: "" }, customerSnapshot: { name: "Buyer", address: "", gstin: "", stateCode: "29" }, lines: [{ description: "Service", hsnSac: "9983", quantity: 1, unitMinor: 10000, taxableMinor: 10000, gstRateBasisPoints: 1800, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, totalMinor: 10000 }], totals: { taxableMinor: 10000, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, totalMinor: 10000 }, notes: "" };
  assert.match(printableIndiaBill(sale), /Reverse charge:<\/strong> Yes/);
});
