import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogCsv } from "../apps/dashboard/src/plugins/catalog/catalog-csv.js";
import { parseCsvRows } from "../integrations/harvey/import.mjs";

test("catalog CSV preserves text and neutralizes spreadsheet formulas", () => {
  const workbook = { columns: [{ id: "name", name: "Name" }, { id: "price", name: "Price" }], rows: [{ cells: { name: 'Flyers, "large"\nsecond line', price: "=1+2" } }] };
  const csv = catalogCsv(workbook);
  assert.ok(csv.startsWith("\uFEFF"));
  const [row] = parseCsvRows(csv, { label: "catalog CSV" });
  assert.equal(row.Name, 'Flyers, "large"\nsecond line');
  assert.equal(row.Price, "'=1+2");
});
