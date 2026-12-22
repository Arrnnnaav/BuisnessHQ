import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { billFields, validGstin } from "../apps/dashboard/src/core/ocr/bill-fields.js";
import { boxesFromMap, rowsFromWords } from "../apps/dashboard/src/core/ocr/ocr-engine.js";

test("GST invoice text becomes form fields", () => {
  assert.deepEqual(billFields(["Shree Ganesh Paper Mart", "14 MG Road, Pune 411001", "GSTIN: 27AAPFU0939F1ZV", "TAX INVOICE", "Invoice No: SGP/2026/0148  Date: 14/12/2026", "Due Date: 13/01/2027", "Item  HSN  Qty  Rate  Amount", "A4 copier paper  4802  40  245.00  9,800.00", "Taxable Value 11,400.00", "CGST @ 9% 1,026.00", "SGST @ 9% 1,026.00", "Grand Total ₹ 13,452.00"]),
    { gstin: "27AAPFU0939F1ZV", invoiceReference: "SGP/2026/0148", issueDate: "2026-12-14", dueDate: "2027-01-13", amount: "13452.00", tax: "2052.00", supplierName: "Shree Ganesh Paper Mart" });
});

test("receipt text with typical misreads still gives number, date and total", () => {
  const fields = billFields(["CITY FUELS", "NH48 Vadodara", "Bil1 No ：88213", "Date :09-Dec-2026 18:42", "Diesel 21.50 L x 90.12", "TOTALRs. 1937.58"]);
  assert.deepEqual(fields, { invoiceReference: "88213", issueDate: "2026-12-09", amount: "1937.58", supplierName: "CITY FUELS" });
});

test("unclear details are left out, not guessed", () => {
  assert.equal(validGstin("27AAPFU0939F1ZV"), true);
  assert.equal(validGstin("27AAPFU0938F1ZV"), false, "one misread digit fails the checksum");
  assert.deepEqual(billFields(["Sub Total 900.00", "Total Qty 12", "Date: 31/02/2026", "GSTIN 27AAPFU0938F1ZV"]), {});
  assert.equal(billFields(["GSTIN 27AAPFU0939F1ZV"], { ownGstin: "27AAPFU0939F1ZV" }).gstin, undefined, "our own GSTIN is not the supplier's");
  assert.equal(billFields(["Date: 03/04/2026"], { dayFirst: false }).issueDate, "2026-03-04");
  assert.equal(billFields(["CGST 9% 45.00 SGST 9% 45.00", "CGST 45.00", "Total 590.00"]).tax, "90.00", "repeated tax rows count once");
});

test("text regions become boxes and tilted words keep their row", () => {
  const map = new Float32Array(40 * 20); for (let y = 5; y < 10; y++) for (let x = 4; x < 34; x++) map[y * 40 + x] = 0.9;
  const [box, ...rest] = boxesFromMap(map, 40, 20);
  assert.equal(rest.length, 0); assert.ok(Math.abs(box.cx - 19) < 0.6 && Math.abs(box.cy - 7.5) < 0.6 && box.w > 30 && box.h > 5);
  const at = (text, x, y) => { const angle = 0.05; return { text, box: { cx: x * Math.cos(angle) - y * Math.sin(angle), cy: x * Math.sin(angle) + y * Math.cos(angle), w: 100, h: 20, angle } }; };
  assert.deepEqual(rowsFromWords([at("500.00", 900, 100), at("Total", 60, 100), at("Tax", 60, 130)]), ["Total  500.00", "Tax"]);
});

test("bundled models are the reviewed files", () => {
  const notice = readFileSync(new URL("../apps/dashboard/public/ocr/NOTICE.txt", import.meta.url), "utf8");
  for (const name of ["detect.onnx", "read.onnx"]) assert.ok(notice.includes(createHash("sha256").update(readFileSync(new URL(`../apps/dashboard/public/ocr/${name}`, import.meta.url))).digest("hex")), name);
});
