import { createHash, randomUUID } from "node:crypto";

const clean = (value) => value == null ? "" : String(value);

export function createWorkbook(existing = {}) {
  const columns = Array.isArray(existing.columns) && existing.columns.length
    ? existing.columns.map((column, index) => ({ id: column.id ?? `column-${index + 1}`, name: clean(column.name) || `Column ${index + 1}`, type: column.type ?? "text" }))
    : [{ id: "name", name: "Name", type: "text" }];
  return {
    id: existing.id ?? randomUUID(),
    columns,
    rows: (existing.rows ?? []).map((row) => ({ id: row.id ?? randomUUID(), cells: { ...(row.cells ?? row) } })),
    mergedRanges: [...(existing.mergedRanges ?? [])],
    updatedAt: existing.updatedAt ?? new Date().toISOString(),
  };
}

export function addColumn(workbook, { id, name, type = "text" } = {}) {
  if (!clean(name).trim()) throw new Error("A catalog column needs a name");
  const next = createWorkbook(workbook);
  const columnId = id ?? `column-${randomUUID()}`;
  if (next.columns.some((column) => column.id === columnId || column.name.toLowerCase() === name.toLowerCase())) throw new Error("That catalog column already exists");
  next.columns.push({ id: columnId, name: clean(name).trim(), type });
  next.updatedAt = new Date().toISOString();
  return next;
}

export function addRow(workbook, cells = {}) {
  const next = createWorkbook(workbook);
  next.rows.push({ id: randomUUID(), cells: { ...cells } });
  next.updatedAt = new Date().toISOString();
  return next;
}

export function updateCell(workbook, rowId, columnId, value) {
  const next = createWorkbook(workbook);
  const row = next.rows.find((item) => item.id === rowId);
  if (!row) throw new Error("Catalog row not found");
  if (!next.columns.some((column) => column.id === columnId)) throw new Error("Catalog column not found");
  row.cells[columnId] = value;
  next.updatedAt = new Date().toISOString();
  return next;
}

export function mergeCells(workbook, range) {
  if (!/^r\d+:r\d+:c\d+:c\d+$/.test(String(range))) throw new Error("A merge range must look like r1:r2:c1:c2");
  const next = createWorkbook(workbook);
  if (!next.mergedRanges.includes(range)) next.mergedRanges.push(range);
  next.updatedAt = new Date().toISOString();
  return next;
}

export function importTables(workbook, tables = []) {
  let next = createWorkbook(workbook);
  const conflicts = [];
  for (const table of tables) {
    const headers = (table.headers ?? []).map((header) => clean(header).trim()).filter(Boolean);
    for (const header of headers) {
      if (!next.columns.some((column) => column.name.toLowerCase() === header.toLowerCase())) next = addColumn(next, { id: header.toLowerCase().replace(/[^a-z0-9]+/g, "-") || `column-${randomUUID()}`, name: header });
    }
    const ids = new Map(next.columns.map((column) => [column.name.toLowerCase(), column.id]));
    for (const values of table.rows ?? []) {
      const cells = {};
      headers.forEach((header, index) => { cells[ids.get(header.toLowerCase())] = values[index] ?? ""; });
      const matchingField = cells[ids.get("sku")] ? "sku" : "name";
      const matchingColumnId = ids.get(matchingField);
      const key = cells[matchingColumnId];
      const matches = key ? next.rows.filter((row) => row.cells[matchingColumnId] === key) : [];
      if (matches.length > 1) throw new Error(`Multiple catalog rows share the same ${matchingField === "sku" ? "SKU" : "name"}. Make the identifiers unique before importing.`);
      const existing = matches[0];
      if (existing) { conflicts.push({ key, source: table.name ?? "import", rowId: existing.id, before: { ...existing.cells }, after: { ...existing.cells, ...cells } }); Object.assign(existing.cells, cells); }
      else next.rows.push({ id: randomUUID(), cells });
    }
  }
  next.updatedAt = new Date().toISOString();
  return { workbook: next, conflicts };
}

export function workbookImportReviewToken(workbook, tables) {
  return createHash("sha256").update(JSON.stringify({ format: "businessos.catalog-import-review.v1", workbook, tables })).digest("hex");
}

export function previewWorkbookImport(workbook, tables) {
  const result = importTables(workbook, tables);
  const existing = new Set(workbook.rows.map((row) => row.id));
  const added = result.workbook.rows.filter((row) => !existing.has(row.id)).map((row) => row.cells);
  return { reviewToken: workbookImportReviewToken(workbook, tables), changes: result.conflicts, addedRows: added.length, added, columns: result.workbook.columns };
}
