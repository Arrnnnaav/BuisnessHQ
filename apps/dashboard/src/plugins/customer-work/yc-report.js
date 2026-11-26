export function parseYcReport(contents) {
  if (typeof contents !== "string" || contents.length > 1_000_000) throw new Error("Choose a report under 1 MB.");
  let rows;
  try { rows = JSON.parse(contents); } catch { throw new Error("Choose a valid JSON report."); }
  if (!Array.isArray(rows)) throw new Error("The YC report needs a company list.");
  if (rows.length > 500) throw new Error("A report can contain at most 500 companies.");
  return rows.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Each company must be an object.");
    const read = (key, max) => { const value = row[key]; if (value == null) return ""; if (typeof value !== "string" || value.length > max) throw new Error(`The ${key} field must be text under ${max} characters.`); return value.trim(); };
    const name = read("name", 200); const listing = read("one_liner", 1900); const rawUrl = read("yc_url", 2000);
    let sourceUrl = "";
    try { const url = new URL(rawUrl); if (url.protocol === "https:" && url.hostname === "www.ycombinator.com" && !url.username && !url.password && url.pathname.startsWith("/companies/")) sourceUrl = url.href; } catch { /* Owner can add a source. */ }
    return { name, sourceUrl, observation: listing ? `YC listing describes: ${listing}` : "", observedOn: "", email: "", phone: "" };
  });
}
