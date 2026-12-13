import assert from "node:assert/strict";
import { test } from "node:test";
import { printableQuote } from "../apps/dashboard/src/plugins/customer-work/printable-quote.js";
import { formatQuoteAmount } from "../apps/dashboard/src/plugins/customer-work/quote-amount.js";

const quote = { status: "approved", title: "Print <script>alert(1)</script>", currency: "INR", fractionDigits: 2, totalMinor: 301, terms: "No <b>rush</b>", validUntil: "2026-12-31T00:00:00.000Z", contactSnapshot: { name: "Owner & Co", company: "Example", email: "buyer@example.test", phone: "" }, lines: [{ description: "Cards & signs", quantity: 1, unitMinor: 301, amountMinor: 301 }] };

test("quote display preserves exact minor units even near the safe integer limit", () => {
  assert.equal(formatQuoteAmount({ currency: "USD", fractionDigits: 2, totalMinor: 9007199254740901 }, "en-US"), "$90,071,992,547,409.01");
  assert.equal(formatQuoteAmount({ currency: "JPY", fractionDigits: 0, totalMinor: 1234 }, "en-US"), "¥1,234");
  assert.equal(formatQuoteAmount({ currency: "KWD", fractionDigits: 3, totalMinor: 1234 }, "en-US"), "KWD 1.234");
  assert.match(formatQuoteAmount({ currency: "USD", fractionDigits: 2, totalMinor: 101 }, "ar-EG-u-nu-arab"), /١٫٠١/);
  assert.throws(() => formatQuoteAmount({ currency: "USD", fractionDigits: 2, totalMinor: -1 }, "en-US"), /amount/i);
});

test("printable quote escapes owner data and uses the approved snapshot", () => {
  const html = printableQuote(quote);
  assert.match(html, /Owner &amp; Co/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/i);
  assert.match(html, /INR 3\.01/);
  assert.match(html, /No &lt;b&gt;rush&lt;\/b&gt;/);
  assert.match(html, /Taxes excluded/);
  const withSeller = printableQuote({ ...quote, sellerSnapshot: { businessName: "Printer <Co>", legalName: "Printer & Sons Ltd", email: "sales@example.test" } });
  assert.match(withSeller, /Printer &lt;Co&gt;/);
  assert.match(withSeller, /sales@example.test/);
  assert.match(withSeller, /Legal name: Printer &amp; Sons Ltd/);
});

test("printable quote requires approved content and formats zero and three decimal currencies", () => {
  assert.throws(() => printableQuote({ ...quote, status: "draft" }), /approved/i);
  assert.throws(() => printableQuote({ ...quote, contactSnapshot: null }), /approved/i);
  assert.match(printableQuote({ ...quote, currency: "JPY", fractionDigits: 0, totalMinor: 3, lines: [{ ...quote.lines[0], unitMinor: 3, amountMinor: 3 }] }), /JPY 3/);
  assert.match(printableQuote({ ...quote, currency: "KWD", fractionDigits: 3, totalMinor: 1234, lines: [{ ...quote.lines[0], unitMinor: 1234, amountMinor: 1234 }] }), /KWD 1\.234/);
});
