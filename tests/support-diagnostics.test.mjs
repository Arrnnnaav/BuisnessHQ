import assert from "node:assert/strict";
import { test } from "node:test";
import { supportDiagnostics } from "../apps/dashboard/src/core/activity/support-diagnostics.js";

test("diagnostics contain only allowlisted event names and valid times", () => {
  const report = supportDiagnostics([
    { action: "crm.research-searched", timestamp: "2026-11-05T10:00:00Z", query: "private query", ownerId: "secret-owner" },
    { action: "crm.acknowledgment-failed", timestamp: "2026-11-05T10:01:00Z", reason: "secret@example.test" },
    { action: "customer-sync.receive", timestamp: "2026-11-05T10:01:30Z", peerId: "secret-peer", transfer: "private-transfer" },
    { action: "customer-sync.exchange-failed", timestamp: "2026-11-05T10:01:35Z", reason: "private-record" },
    { action: "task-sync.exchange-failed", timestamp: "2026-11-05T10:01:36Z", reason: "private-task" },
    { action: "customer-sync.unrecognized", timestamp: "2026-11-05T10:01:40Z" },
    { action: "private-token", timestamp: "2026-11-05T10:02:00Z" },
    { action: "crm.research-searched", timestamp: "bad time" },
  ], "2026-11-05T11:00:00Z");
  assert.deepEqual(report.events, [{ action: "crm.research-searched", time: "2026-11-05T10:00:00.000Z" }, { action: "crm.acknowledgment-failed", time: "2026-11-05T10:01:00.000Z" }, { action: "customer-sync.receive", time: "2026-11-05T10:01:30.000Z" }, { action: "customer-sync.exchange-failed", time: "2026-11-05T10:01:35.000Z" }, { action: "task-sync.exchange-failed", time: "2026-11-05T10:01:36.000Z" }]);
  assert.doesNotMatch(JSON.stringify(report), /private|secret|example\.test/);
  assert.equal(report.logConsistency, "not-checked");
  assert.equal(report.eventsStatus, "available");
  assert.deepEqual(supportDiagnostics(null, "2026-11-05T11:00:00Z").events, []);
  assert.equal(supportDiagnostics(null, "2026-11-05T11:00:00Z").eventsStatus, "unavailable");
  assert.equal(supportDiagnostics([], "2026-11-05T11:00:00Z", "inconsistent").logConsistency, "inconsistent");
  assert.equal(supportDiagnostics([], "2026-11-05T11:00:00Z", "secret").logConsistency, "not-checked");
});
