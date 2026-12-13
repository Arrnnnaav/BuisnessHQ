export const splitRow = (line) => { const cells = []; let cell = ""; let quoted = false; for (let index = 0; index < line.length; index += 1) { const char = line[index]; if (char === '"' && line[index + 1] === '"') { cell += '"'; index += 1; } else if (char === '"') quoted = !quoted; else if (char === "," && !quoted) { cells.push(cell.trim()); cell = ""; } else cell += char; } cells.push(cell.trim()); return cells; };

export function parseCatalog(content, format = "csv") {
  if (format === "json") { const parsed = JSON.parse(content); if (!Array.isArray(parsed)) throw new Error("Catalog JSON must be an array of products"); return parsed; }
  const lines = String(content ?? "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error("Catalog CSV needs a header and at least one product");
  const headers = splitRow(lines[0]).map((header) => header.toLowerCase().replace(/[^a-z0-9]/g, ""));
  return lines.slice(1).map((line) => Object.fromEntries(splitRow(line).map((value, index) => [headers[index], value])));
}
