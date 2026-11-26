export function parseFinderReport(contents) {
  if (typeof contents !== "string" || contents.length > 1_000_000) throw new Error("Choose a report under 1 MB.");
  let report;
  try { report = JSON.parse(contents); } catch { throw new Error("Choose a valid JSON report."); }
  if (!report || !Array.isArray(report.prospects)) throw new Error("The report needs a prospects list.");
  if (report.prospects.length > 500) throw new Error("A report can contain at most 500 prospects.");
  const read = (item, key, max) => {
    const value = item[key];
    if (value == null) return "";
    if (typeof value !== "string" || value.length > max) throw new Error(`The ${key} field must be text under ${max} characters.`);
    return value.trim();
  };
  return report.prospects.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Each prospect must be an object.");
    const checked = read(item, "checked_at", 100);
    const reportContext = { whyFit: read(item, "why_fit", 2000), whyNow: read(item, "why_now", 2000), nextStep: read(item, "next_step", 2000), caution: read(item, "caution", 2000) };
    return { name: read(item, "name", 200), sourceUrl: read(item, "source_url", 2000), observation: read(item, "evidence", 2000), observedOn: /^\d{4}-\d{2}-\d{2}/.test(checked) ? checked.slice(0, 10) : "", email: "", phone: "", ...(Object.values(reportContext).some(Boolean) ? { reportContext } : {}) };
  });
}
