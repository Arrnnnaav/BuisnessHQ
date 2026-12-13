import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFinderReport } from "../apps/dashboard/src/plugins/customer-work/finder-report.js";

test("finder report produces reviewable candidates without inventing contacts or evidence", () => {
  const report = JSON.stringify({ schema_version: 2, prospects: [{ name: "Example shop", source_url: "https://example.test/post", evidence: "Owner described a need", checked_at: "2026-11-05", why_fit: "Small team", why_now: "Recent request", next_step: "Review public discussion", caution: "Check the source", contact_route: { status: "not_found" } }, { name: "Incomplete" }] });
  const candidates = parseFinderReport(report);
  assert.equal(candidates.length, 2);
  assert.deepEqual(candidates[0], { name: "Example shop", sourceUrl: "https://example.test/post", observation: "Owner described a need", observedOn: "2026-11-05", email: "", phone: "", reportContext: { whyFit: "Small team", whyNow: "Recent request", nextStep: "Review public discussion", caution: "Check the source" } });
  assert.equal(candidates[1].sourceUrl, "");
  assert.equal(candidates[1].observedOn, "");
});

test("finder report rejects invalid shapes, excessive sizes and non-text fields", () => {
  assert.throws(() => parseFinderReport("{"), /valid JSON/);
  assert.throws(() => parseFinderReport(JSON.stringify({ prospects: {} })), /prospects/);
  assert.throws(() => parseFinderReport(JSON.stringify({ prospects: Array(501).fill({}) })), /500/);
  assert.throws(() => parseFinderReport(JSON.stringify({ prospects: [{ name: { nested: true } }] })), /text/);
  assert.throws(() => parseFinderReport(JSON.stringify({ prospects: [{ next_step: "x".repeat(2001) }] })), /text/);
});
