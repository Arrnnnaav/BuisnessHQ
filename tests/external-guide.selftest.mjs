import assert from "node:assert/strict";
import { ExternalGuideSession, validateExternalGuideUrl } from "../core/runtime/index.mjs";

assert.equal(validateExternalGuideUrl("https://search.google.com/search-console"), "https://search.google.com/search-console");
assert.throws(() => validateExternalGuideUrl("https://evil.example"), /allowlisted/);

// A matcher that always answers with the first element when one is present.
const matcher = { match: async (tenantId, { elements, host }) => { assert.equal(tenantId, "tenant-1"); assert.equal(host, "search.google.com"); return { index: elements.length ? 0 : null, confidence: elements.length ? "high" : "low" }; } };

// A minimal workflow engine that records requested and decided workflows so we can assert a
// guide session is surfaced in "Needs You" and resolved on completion.
const requested = [];
const decided = [];
const fakeWorkflow = {
  request: async (action) => { const wf = { id: `wf-${requested.length}`, ...action, status: "awaiting-approval" }; requested.push(wf); return wf; },
  decide: async (id, decision, opts) => { const wf = { id, decision, ...opts, status: "completed" }; decided.push(wf); return wf; },
};

async function main() {
  requested.length = 0; decided.length = 0;
  const session = new ExternalGuideSession({ matcher, workflowEngine: fakeWorkflow });
  const started = await session.start({ playbookId: "search-console", tenantId: "tenant-1" });
  assert.ok(started.workflowId, "starting a guide should create an approval workflow");
  assert.equal(requested.length, 1);
  assert.equal(requested[0].tenantId, "tenant-1");
  assert.equal(requested[0].capability, "pointai.guide-session");

  await assert.rejects(() => session.observe(started.id, { tenantId: "tenant-other" }), /not found/);
  await assert.rejects(() => session.advance(started.id, "tenant-other"), /not found/);
  await assert.rejects(() => session.complete(started.id, "tenant-other"), /not found/);
  const observed = await session.observe(started.id, { tenantId: "tenant-1", host: "evil.example", goal: "settings", elements: [{ tag: "input", text: "", value: "secret-value", aria: "Settings" }] });
  assert.equal(observed.elements[0].value, undefined);
  assert.equal(observed.match.index, 0);

  // Advancing past the final step completes the session and resolves the approval workflow.
  const playbookSteps = 4; // search-console has 4 steps
  for (let i = 0; i < playbookSteps; i += 1) await session.advance(started.id);
  const completed = session.list({ tenantId: "tenant-1" })[0];
  assert.equal(completed.status, "completed");
  assert.equal(decided.length, 1);
  assert.equal(decided[0].decision, "approved");
  assert.equal(decided[0].tenantId, "tenant-1");
  await session.complete(started.id, "tenant-1");
  assert.equal(decided.length, 1, "completion must be idempotent");
  const early = await session.start({ playbookId: "search-console", tenantId: "tenant-1" });
  assert.equal((await session.complete(early.id, "tenant-1")).status, "completed");

  // Sessions are listable per tenant; a different tenant sees none.
  assert.equal(session.list({ tenantId: "tenant-other" }).length, 0);
  assert.equal(session.list({ tenantId: "tenant-1" }).length, 2);

  console.log("external guide self-test passed");
}

main().catch((e) => { console.error(e); process.exit(1); });
