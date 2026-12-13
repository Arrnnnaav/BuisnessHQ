import assert from "node:assert/strict";
import test from "node:test";
import { accountingCurrencyDigits, formatAccountingMoney, parseAccountingAmount } from "../apps/dashboard/src/core/accounting/accounting-money.js";

test("accounting amount parser converts currency units to exact minor units", () => {
  assert.equal(parseAccountingAmount("125.50", "INR"), 12550);
  assert.equal(parseAccountingAmount("125.5", "USD"), 12550);
  assert.equal(parseAccountingAmount("125", "JPY"), 125);
  assert.equal(accountingCurrencyDigits("KWD"), 3);
  assert.equal(parseAccountingAmount("1.234", "KWD"), 1234);
});

test("accounting amount parser rejects rounding, signs, zero and overflow", () => {
  for (const value of ["1.001", "-1", "0", "0.00", "1e3", "", "9007199254740991"]) assert.throws(() => parseAccountingAmount(value, "INR"));
});

test("accounting amount formatter respects the functional currency precision", () => {
  assert.match(formatAccountingMoney(12550, "INR"), /125\.50/);
  assert.match(formatAccountingMoney(1234, "KWD"), /1\.234/);
});
