function cell(value) {
  let text = String(value ?? "");
  if (/^[\s\p{Cc}]*[=+\-@]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function catalogCsv(workbook) {
  const rows = [workbook.columns.map((column) => column.name), ...workbook.rows.map((row) => workbook.columns.map((column) => row.cells[column.id]))];
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
