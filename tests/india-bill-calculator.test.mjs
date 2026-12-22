import assert from "node:assert/strict";
import test from "node:test";
import { calculateIndiaBill, validateGstin, validateIndianStateCode } from "../core/accounting/india-bill-calculator.mjs";

test("calculates intra-state GST with exact minor-unit totals", () => {
  const bill = calculateIndiaBill({ mode: "gst_tax_invoice", supplierStateCode: "27", placeOfSupplyStateCode: "27", lines: [{ description: "Design service", hsnSac: "9983", quantity: 2, unitMinor: 10000, discountMinor: 1000, gstRateBasisPoints: 1800 }] });
  assert.deepEqual(bill.lines[0], { description: "Design service", hsnSac: "9983", quantity: 2, unitMinor: 10000, grossMinor: 20000, discountMinor: 1000, taxableMinor: 19000, gstRateBasisPoints: 1800, cgstMinor: 1710, sgstMinor: 1710, igstMinor: 0, cessMinor: 0, totalMinor: 22420 });
  assert.deepEqual(bill.totals, { grossMinor: 20000, discountMinor: 1000, taxableMinor: 19000, cgstMinor: 1710, sgstMinor: 1710, igstMinor: 0, cessMinor: 0, taxMinor: 3420, totalMinor: 22420 });
});

test("calculates inter-state IGST and explicit cess", () => {
  const bill = calculateIndiaBill({ mode: "gst_tax_invoice", supplierStateCode: "27", placeOfSupplyStateCode: "29", lines: [{ description: "Goods", hsnSac: "9403", quantity: 1, unitMinor: 9999, discountMinor: 0, gstRateBasisPoints: 1200, cessRateBasisPoints: 100 }] });
  assert.equal(bill.lines[0].igstMinor, 1200); assert.equal(bill.lines[0].cessMinor, 100); assert.equal(bill.totals.totalMinor, 11299);
});

test("non-GST and bill-of-supply modes never add GST", () => {
  for (const mode of ["non_gst_invoice", "bill_of_supply"]) assert.equal(calculateIndiaBill({ mode, lines: [{ description: "Service", hsnSac: "", quantity: 1, unitMinor: 5000, discountMinor: 0, gstRateBasisPoints: 0 }] }).totals.totalMinor, 5000);
});

test("reverse-charge invoices disclose the rate without collecting supplier GST", () => {
  const bill = calculateIndiaBill({ mode: "gst_tax_invoice", reverseCharge: true, supplierStateCode: "27", placeOfSupplyStateCode: "29", lines: [{ description: "RCM service", hsnSac: "9983", quantity: 1, unitMinor: 10000, discountMinor: 0, gstRateBasisPoints: 1800 }] });
  assert.equal(bill.reverseCharge, true); assert.equal(bill.lines[0].igstMinor, 0); assert.equal(bill.totals.taxMinor, 0); assert.equal(bill.totals.totalMinor, 10000);
});

test("rejects malformed tax inputs and recognizes GSTIN shape", () => {
  assert.equal(validateGstin("27AAPFU0939F1ZV"), true); assert.equal(validateGstin("NOT-A-GSTIN"), false);
  assert.equal(validateIndianStateCode("27"), true); assert.equal(validateIndianStateCode("39"), false);
  assert.throws(() => calculateIndiaBill({ mode: "gst_tax_invoice", supplierStateCode: "27", placeOfSupplyStateCode: "27", lines: [{ description: "Bad", hsnSac: "", quantity: 1, unitMinor: 100, discountMinor: 0, gstRateBasisPoints: 1800 }] }), /HSN\/SAC/);
  assert.throws(() => calculateIndiaBill({ mode: "gst_tax_invoice", supplierStateCode: "27", placeOfSupplyStateCode: "27", lines: [{ description: "Bad", hsnSac: "9983", quantity: 1, unitMinor: 100, discountMinor: 101, gstRateBasisPoints: 1800 }] }), /discount/);
});
