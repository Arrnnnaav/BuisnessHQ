import assert from "node:assert/strict";
import { workflowHistoryEntry, systemEventTime } from "../apps/dashboard/src/core/activity/workflow-history.js";

assert.equal(systemEventTime({ timestamp: "2026-11-05T10:00:00Z", at: "older" }), "2026-11-05T10:00:00Z");
assert.equal(systemEventTime({ at: "2026-11-04T10:00:00Z" }), "2026-11-04T10:00:00Z");
assert.equal(systemEventTime({}), null);

const run = { id: "run-1", action: "Publish website change", capability: "site.production.merge", status: "awaiting-approval", createdAt: "2026-10-17T09:00:00Z", input: { token: "PRIVATE-TOKEN", message: "PRIVATE-MESSAGE" }, preview: { body: "PRIVATE-BODY" } };
const pending = workflowHistoryEntry(run);
assert.equal(pending.status, "Needs approval");
assert.equal(pending.timeline.length, 1);
assert.doesNotMatch(JSON.stringify(pending), /PRIVATE-/);

const approved = workflowHistoryEntry({ ...run, status: "completed", decidedAt: "2026-10-17T10:00:00Z", updatedAt: "2026-10-17T10:00:00Z" });
assert.equal(approved.status, "Approved");
assert.match(approved.outcome, /execution is not recorded/);
assert.deepEqual(approved.timeline.map((step) => step.label), ["Requested", "Approved by owner"]);

const uncertain = workflowHistoryEntry({ ...run, status: "completed", decidedAt: "2026-10-17T10:00:00Z", execution: { state: "uncertain", startedAt: "2026-10-17T10:01:00Z", failedAt: "2026-10-17T10:02:00Z", result: { token: "PRIVATE-TOKEN" } } });
assert.equal(uncertain.status, "Needs reconciliation");
assert.equal(uncertain.tone, "attention");
assert.deepEqual(uncertain.timeline.map((step) => step.label), ["Requested", "Approved by owner", "Execution started", "Result uncertain"]);
assert.doesNotMatch(JSON.stringify(uncertain), /PRIVATE-/);
assert.equal(workflowHistoryEntry({ ...run, status: "blocked", updatedAt: "2026-10-17T09:01:00Z" }).status, "Blocked");
assert.equal(workflowHistoryEntry({ ...run, status: "rejected", decidedAt: "2026-10-17T10:00:00Z" }).status, "Rejected");
assert.equal(workflowHistoryEntry({ ...run, status: "completed", execution: { state: "completed", completedAt: "2026-10-17T10:00:00Z" } }).status, "Execution recorded");
console.log("workflow history self-test passed");
