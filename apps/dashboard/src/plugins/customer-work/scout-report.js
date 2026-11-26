const exampleHost = (value) => {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return ["example.com", "example.net", "example.org"].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  } catch { return false; }
};

// Scout's published example is fictional but does not carry a demo flag.
export function isScoutDemoReport(report) {
  return report?.demo === true || report?.meta?.demo === true || (exampleHost(report?.meta?.product_url) && Array.isArray(report?.prospects) && report.prospects.length > 0 && report.prospects.every((item) => exampleHost(item?.final_url || item?.source_url)));
}

export function parseScoutReport(contents) {
  if (typeof contents !== "string" || contents.length > 1_000_000) throw new Error("Choose a report under 1 MB.");
  let report;
  try { report = JSON.parse(contents); } catch { throw new Error("Choose a valid JSON report."); }
  if (report?.meta?.schema_version !== "2.3") throw new Error("This Scout report version is not supported; expected version 2.3.");
  if (!Array.isArray(report.prospects)) throw new Error("The Scout report needs a prospects list.");
  if (report.prospects.length > 500) throw new Error("A report can contain at most 500 prospects.");
  const read = (item, key, max) => {
    const value = item[key];
    if (value == null) return "";
    if (typeof value !== "string" || value.length > max) throw new Error(`The ${key} field must be text under ${max} characters.`);
    return value.trim();
  };
  return report.prospects.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Each prospect must be an object.");
    const checked = read(item, "fetched_at", 100);
    const reportContext = { signalType: read(item, "signal_type", 200), readiness: read(item, "purchase_readiness", 200), channelFit: read(item, "channel_fit", 200), signalDate: read(item, "signal_date", 100), caution: read(item, "caution", 2000) };
    return { name: read(item, "company", 200), sourceUrl: read(item, "final_url", 2000) || read(item, "source_url", 2000), observation: read(item, "evidence_quote", 2000), observedOn: /^\d{4}-\d{2}-\d{2}/.test(checked) ? checked.slice(0, 10) : "", email: "", phone: "", ...(Object.values(reportContext).some(Boolean) ? { reportContext } : {}) };
  });
}
