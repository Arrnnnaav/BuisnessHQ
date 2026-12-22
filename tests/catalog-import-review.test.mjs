import assert from "node:assert/strict";
import { test } from "node:test";
import { TenantStore } from "../core/data/tenant-store.mjs";
import { createWorkbook, previewWorkbookImport } from "../core/data/catalog-workbook.mjs";

test("catalog import matches SKU only to SKU and rejects ambiguous identifiers", () => {
  const workbook = createWorkbook({ columns: [{ id: "name", name: "Name" }, { id: "sku", name: "SKU" }, { id: "price", name: "Price" }], rows: [{ id: "one", cells: { name: "ABC-1", sku: "OTHER", price: "10" } }] });
  const incoming = [{ name: "catalog.csv", headers: ["SKU", "Name", "Price"], rows: [["ABC-1", "New product", "20"]] }];
  const review = previewWorkbookImport(workbook, incoming);
  assert.equal(review.changes.length, 0, "a SKU must not match another row's name");
  assert.equal(review.addedRows, 1);
  const duplicateSku = createWorkbook({ ...workbook, rows: [{ id: "one", cells: { name: "One", sku: "ABC-1" } }, { id: "two", cells: { name: "Two", sku: "ABC-1" } }] });
  assert.throws(() => previewWorkbookImport(duplicateSku, incoming), /multiple.*SKU/i);
  const duplicateName = createWorkbook({ ...workbook, rows: [{ id: "one", cells: { name: "Flyers" } }, { id: "two", cells: { name: "Flyers" } }] });
  assert.throws(() => previewWorkbookImport(duplicateName, [{ headers: ["Name", "Price"], rows: [["Flyers", "20"]] }]), /multiple.*name/i);
});

test("catalog import must match the reviewed file and unchanged workbook", async () => {
  const store = new TenantStore();
  const owner = { id: "owner", email: "owner@example.test" };
  await store.updateWorkbook(owner, { type: "add-column", id: "price", name: "Price" });
  await store.updateWorkbook(owner, { type: "add-row", cells: { name: "Flyers", price: "10" } });
  const tables = [{ name: "prices.csv", headers: ["Name", "Price"], rows: [["Flyers", "20"], ["Cards", "5"]] }];
  const before = await store.getWorkbook(owner);
  const preview = previewWorkbookImport(before, tables);
  assert.equal(preview.changes.length, 1);
  assert.equal(preview.changes[0].before.price, "10");
  assert.equal(preview.changes[0].after.price, "20");
  assert.equal(preview.addedRows, 1);
  assert.deepEqual(await store.getWorkbook(owner), before, "review must not change saved data");
  await assert.rejects(store.importWorkbook(owner, tables, { requireReview: true }), /review/i);
  const modified = structuredClone(tables); modified[0].rows[0][1] = "999";
  await assert.rejects(store.importWorkbook(owner, modified, { reviewToken: preview.reviewToken, requireReview: true }), /changed.*review/i);
  await store.updateWorkbook(owner, { type: "update-cell", rowId: before.rows[0].id, columnId: "price", value: "15" });
  await assert.rejects(store.importWorkbook(owner, tables, { reviewToken: preview.reviewToken, requireReview: true }), /changed.*review/i);
  assert.equal((await store.getWorkbook(owner)).rows[0].cells.price, "15");
  const fresh = previewWorkbookImport(await store.getWorkbook(owner), tables);
  const result = await store.importWorkbook(owner, tables, { reviewToken: fresh.reviewToken, requireReview: true });
  assert.equal(result.workbook.rows.find((row) => row.cells.name === "Flyers").cells.price, "20");
  assert.ok(result.workbook.rows.some((row) => row.cells.name === "Cards"));
});
