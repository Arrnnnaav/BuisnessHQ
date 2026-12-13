import assert from "node:assert/strict";
import { test } from "node:test";
import { contactsCsv, leadsCsv } from "../apps/dashboard/src/plugins/customer-work/contacts-csv.js";
import { parseCsvRows } from "../integrations/harvey/import.mjs";

test("contact CSV preserves text and neutralizes spreadsheet formulas", () => {
  const csv = contactsCsv([{ name: 'A "quoted", name', company: "=1+1", email: "a@example.test", phone: "+91 123", notes: "first line\nsecond line" }, { name: "\t@formula", notes: "-1+2" }]);
  assert.ok(csv.startsWith("\uFEFF"));
  const rows = parseCsvRows(csv.slice(1), { label: "contacts", maxRows: 10 });
  assert.equal(rows[0].Name, 'A "quoted", name');
  assert.equal(rows[0].Company, "'=1+1");
  assert.equal(rows[0].Phone, "'+91 123");
  assert.equal(rows[0].Notes, "first line\nsecond line");
  assert.equal(rows[1].Name, "'\t@formula");
  assert.equal(rows[1].Notes, "'-1+2");
});

test("lead CSV joins contacts, preserves calendar dates and treats fields as text", () => {
  const rows = parseCsvRows(leadsCsv([{ title: "=follow up", status: "new", contactId: "c1", followUpDate: "2026-11-06", dueAt: "2026-11-05T12:00:00Z", research: { sourceUrl: "https://example.test/", observedOn: "2026-11-05", observation: "@check" } }, { title: "Missing contact", contactId: "missing" }], [{ id: "c1", name: "Customer", email: "customer@example.test" }]), { label: "leads", maxRows: 10 });
  assert.equal(rows[0].Lead, "'=follow up");
  assert.equal(rows[0].Contact, "Customer");
  assert.equal(rows[0]["Follow-up date"], "2026-11-06");
  assert.equal(rows[0]["Research observation"], "'@check");
  assert.equal(rows[1].Contact, "");
});

test("legacy timestamp follow-ups export in the business time zone", () => {
  const csv = leadsCsv([{ title: "Legacy", dueAt: "2026-12-02T02:30:00Z" }], [], "America/New_York");
  assert.equal(parseCsvRows(csv, { label: "leads", maxRows: 10 })[0]["Follow-up date"], "2026-12-01");
});
