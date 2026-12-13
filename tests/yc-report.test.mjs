import assert from "node:assert/strict";
import { test } from "node:test";
import { parseYcReport } from "../apps/dashboard/src/plugins/customer-work/yc-report.js";

test("YC Outreach company export maps public listing without guessed contacts or demand", () => {
  const results = parseYcReport(JSON.stringify([{ name: "Example Co", yc_url: "https://www.ycombinator.com/companies/example", one_liner: "Makes tools", founders: [{ email_guesses: ["guess@example.test"], emails_found: ["found@example.test"] }] }]));
  assert.deepEqual(results[0], { name: "Example Co", sourceUrl: "https://www.ycombinator.com/companies/example", observation: "YC listing describes: Makes tools", observedOn: "", email: "", phone: "" });
});

test("YC import rejects malformed lists and does not accept unrelated source URLs", () => {
  assert.throws(() => parseYcReport("{}"), /company list/i);
  assert.throws(() => parseYcReport(JSON.stringify(Array(501).fill({}))), /500/);
  assert.equal(parseYcReport(JSON.stringify([{ name: "X", yc_url: "https://evil.test/companies/x" }]))[0].sourceUrl, "");
});
