import assert from "node:assert/strict";
import { quoteLines } from "../core/data/quote-money.mjs";
const line = { description: "Service", quantity: 3, unitPrice: "0.10" };
assert.equal(quoteLines([line], "INR").totalMinor, 30);
assert.equal(quoteLines([{ ...line, unitPrice: "12" }], "JPY").totalMinor, 36);
assert.equal(quoteLines([{ ...line, unitPrice: "1.123" }], "KWD").totalMinor, 3369);
for (const input of [[], [{ ...line, quantity: -1 }], [{ ...line, quantity: 1.5 }], [{ ...line, unitPrice: "-1" }], [{ ...line, unitPrice: "1.123" }], [{ ...line, unitPrice: 0.1 }], [{ ...line, unitPrice: "999999999999", quantity: 1000000 }]]) assert.throws(() => quoteLines(input, "INR"));
assert.throws(() => quoteLines([line], "ZZZ"));
console.log("quote money self-test passed (integer minor units, currency precision, invalid prices/quantities and overflow)");
