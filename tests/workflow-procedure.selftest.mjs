import assert from "node:assert/strict";
import { procedureDraftForWorkflow } from "../apps/dashboard/src/core/company-brain/workflow-procedure.js";

const id = "12345678-1234-1234-1234-123456789abc";
const run = { id, capability: "site.production.merge", status: "completed", decidedAt: "2026-10-17T12:00:00Z", checkpoints: [{ status: "created", input: "secret" }, { status: "completed", message: "private message" }], input: { token: "secret", body: "private message" }, action: "Sensitive customer message" };
const draft = procedureDraftForWorkflow(run);
assert.equal(draft.source, `workflow:${id}`);
assert.match(draft.value, /created → completed/);
assert.doesNotMatch(JSON.stringify(draft), /secret|private message|Sensitive customer message/);
assert.equal(procedureDraftForWorkflow({ ...run, status: "awaiting-approval" }), null);
assert.equal(procedureDraftForWorkflow({ ...run, decidedAt: null }), null);
assert.equal(procedureDraftForWorkflow({ ...run, capability: "unknown" }), null);
console.log("workflow procedure self-test passed");
