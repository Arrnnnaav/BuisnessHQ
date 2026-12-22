import assert from "node:assert/strict";
import { test } from "node:test";
import { isScoutDemoReport, parseScoutReport } from "../apps/dashboard/src/plugins/customer-work/scout-report.js";

test("Scout output maps company and source evidence without asserting verification or contacts", () => {
  const report = JSON.stringify({ meta: { schema_version: "2.3" }, prospects: [{ company: "Example studio", name: "Person", source_url: "https://example.test/original", final_url: "https://example.test/resolved", fetched_at: "2026-08-19", evidence_quote: "Needs help", verification: "signal_confirmed", channel_url: "https://example.test/contact", signal_type: "hiring", purchase_readiness: "adjacent", channel_fit: "inappropriate", signal_date: "2026-08-01", caution: "Applicant form only" }, { company: "", name: "Only a person" }] });
  const results = parseScoutReport(report);
  assert.deepEqual(results[0], { name: "Example studio", sourceUrl: "https://example.test/resolved", observation: "Needs help", observedOn: "2026-08-19", email: "", phone: "", reportContext: { signalType: "hiring", readiness: "adjacent", channelFit: "inappropriate", signalDate: "2026-08-01", caution: "Applicant form only" } });
  assert.equal(results[1].name, "");
});

test("Scout rejects malformed or unsupported runs", () => {
  assert.throws(() => parseScoutReport("{"), /valid JSON/);
  assert.throws(() => parseScoutReport(JSON.stringify({ meta: { schema_version: "1.0" }, prospects: [] })), /version/i);
  assert.throws(() => parseScoutReport(JSON.stringify({ meta: { schema_version: "2.3" }, prospects: Array(501).fill({}) })), /500/);
  assert.throws(() => parseScoutReport(JSON.stringify({ meta: { schema_version: "2.3" }, prospects: [{ caution: "x".repeat(2001) }] })), /text/);
});

test("detects the upstream fictional example without labeling mixed real sources as demo", () => {
  const sample = { meta: { schema_version: "2.3", product_url: "https://www.example.com" }, prospects: [{ company: "Fictional studio", final_url: "https://forum.example.com/t/1" }, { company: "Fictional shop", source_url: "https://jobs.example.com/listing/2" }] };
  assert.equal(isScoutDemoReport(sample), true);
  assert.equal(isScoutDemoReport({ ...sample, prospects: [...sample.prospects, { source_url: "https://real-business.test/story" }] }), false);
  assert.equal(isScoutDemoReport({ meta: { demo: true }, prospects: [] }), true);
});
