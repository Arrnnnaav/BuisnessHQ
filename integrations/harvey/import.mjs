const COLUMNS = ["email", "first_name", "last_name", "company_name", "email_status", "score", "source", "status"];

export function parseCsvRows(csv, { label = "CSV", maxRows = 1000 } = {}) {
  if (typeof csv !== "string" || !csv.trim() || csv.length > 1_000_000) throw new Error(`Choose a ${label} under 1 MB`);
  const rows = []; let row = []; let cell = ""; let quoted = false; let quoteClosed = false;
  const input = csv.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') { quoted = false; quoteClosed = true; }
      else cell += ch;
    } else if (quoteClosed && ch !== "," && ch !== "\n" && !(ch === "\r" && input[i + 1] === "\n")) {
      throw new Error(`Invalid ${label} quoting`);
    } else if (ch === '"') {
      if (cell) throw new Error(`Invalid ${label} quoting`);
      quoted = true;
    } else if (ch === ",") { row.push(cell); cell = ""; quoteClosed = false; }
    else if (ch === "\n") { row.push(cell.replace(/\r$/, "")); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; quoteClosed = false; }
    else cell += ch;
  }
  if (quoted) throw new Error(`Unclosed quote in ${label}`);
  row.push(cell.replace(/\r$/, "")); if (row.some(Boolean)) rows.push(row);
  const [headers, ...data] = rows;
  if (!headers || new Set(headers).size !== headers.length) throw new Error(`Invalid ${label} headers`);
  if (data.length > maxRows) throw new Error(`Import at most ${maxRows} rows at a time`);
  return data.map((values) => {
    if (values.length !== headers.length) throw new Error(`${label} row has the wrong number of columns`);
    return Object.fromEntries(headers.map((name, index) => [name, values[index].trim()]));
  });
}

export function parseHarveyCsv(csv) {
  const rows = parseCsvRows(csv, { label: "Harvey CSV" });
  const headers = csv.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0].split(",");
  if (COLUMNS.some((name) => !headers.includes(name))) throw new Error("CSV is missing Harvey prospect columns");
  return rows;
}
