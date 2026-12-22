import assert from "node:assert/strict";
import test from "node:test";
import { printableInvoice } from "../core/accounting/printable-invoice.mjs";
import { upiLink } from "../core/accounting/upi-qr.mjs";

const invoice = { id: "invoice-1", number: "INV-2026-000001", status: "partially_paid", ledgerJournalId: "journal-1", issueDate: "2026-11-27", dueDate: "2026-12-27", currency: "INR", title: "Website <build>", lines: [{ description: "Implementation <script>alert(1)</script>", quantity: 1, unitMinor: 25000, amountMinor: 25000 }], totalMinor: 25000, outstandingMinor: 15000, customerSnapshot: { name: "Buyer & Co", email: "buyer@example.test" }, sellerSnapshot: { businessName: "Seller <Ltd>" } };

test("printable invoice escapes snapshots and reconciles posted settlements", () => {
  const html = printableInvoice({ invoice, payments: [{ status: "posted", amountMinor: 10000 }], credits: [] });
  assert.match(html, /Invoice INV-2026-000001/); assert.match(html, /INR 150\.00/);
  assert.match(html, /Buyer &amp; Co/); assert.match(html, /Seller &lt;Ltd&gt;/); assert.doesNotMatch(html, /<script>/);
  assert.match(html, /default-src 'none'/);
});

test("printable invoice refuses pending or inconsistent records", () => {
  assert.throws(() => printableInvoice({ invoice: { ...invoice, status: "pending_post", ledgerJournalId: null } }), /posted invoice/);
  assert.throws(() => printableInvoice({ invoice, payments: [], credits: [] }), /balance/);
});

test("unpaid rupee invoices carry a UPI pay code only when the owner saved a UPI ID", () => {
  const print = (upi, change = {}) => printableInvoice({ invoice: { ...invoice, ...change }, payments: [{ status: "posted", amountMinor: 10000 }], credits: [], upi });
  const profile = { upiId: "shop@okbank", businessName: "A & B <Shop>" };
  const html = print(profile); assert.match(html, /<svg/); assert.match(html, /Scan to pay ₹150\.00 by UPI/); assert.doesNotMatch(html, /<Shop>/);
  assert.doesNotMatch(print({ businessName: "A" }), /<svg/); assert.doesNotMatch(print(profile, { currency: "USD" }), /<svg/);
  assert.equal(upiLink({ upiId: "shop@okbank", name: "A & B", amountMinor: 15005, reference: "INV-1" }), "upi://pay?pa=shop@okbank&pn=A%20%26%20B&am=150.05&cu=INR&tn=INV-1");
});
