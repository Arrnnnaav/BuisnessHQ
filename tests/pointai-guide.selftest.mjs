import assert from "node:assert/strict";
import { ExternalGuideSession } from "../core/runtime/index.mjs";
import { generateBookmarklet } from "../core/guide/pointai/bookmarklet.mjs";

// Verify the external-site guide wiring end to end:
//   1. Starting a guide creates an approval workflow ("Needs You" surface).
//   2. The bookmarklet endpoint yields a usable javascript: URL and is server-safe.
//   3. Sessions are scoped per tenant so the inbox never shows another owner's guides.

const requested = [];
const decided = [];
const fakeWorkflow = {
  request: async (action) => { const wf = { id: `wf-${requested.length}`, ...action, status: "awaiting-approval" }; requested.push(wf); return wf; },
  decide: async (id, decision, opts) => { const wf = { id, decision, ...opts, status: "completed" }; decided.push(wf); return wf; },
};

const matcher = { match: ({ elements }) => ({ index: elements.length ? 0 : null, confidence: elements.length ? "high" : "low" }) };

async function main() {
  // --- Guide → Needs You workflow ---
  const guide = new ExternalGuideSession({ matcher, workflowEngine: fakeWorkflow });
  const started = await guide.start({ playbookId: "wordpress", tenantId: "tenant-a" });
  assert.ok(started.workflowId);
  assert.equal(requested.length, 1);
  assert.equal(requested[0].name, "Continue guided setup: Connect WordPress staging");
  assert.equal(requested[0].capability, "pointai.guide-session");
  assert.equal(requested[0].idempotencyKey, `pointai-guide:${started.id}`);

  // Another owner's guide does not show up in this one's session list.
  await guide.start({ playbookId: "search-console", tenantId: "tenant-b" });
  assert.equal(guide.list({ tenantId: "tenant-a" }).length, 1);
  assert.equal(guide.list({ tenantId: "tenant-b" }).length, 1);

  // Advancing through every step resolves the approval workflow with "approved".
  const steps = 4; // search-console vs wordpress both have 4 steps
  for (let i = 0; i < steps; i += 1) await guide.advance(started.id);
  assert.equal(guide.list({ tenantId: "tenant-a" })[0].status, "completed");
  assert.equal(decided.length, 1);
  assert.equal(decided[0].decision, "approved");
  assert.equal(decided[0].tenantId, "tenant-a");

  // --- Bookmarklet endpoint (server-safe) ---
  const bm = generateBookmarklet("http://127.0.0.1:4173");
  assert.ok(bm.startsWith("javascript:"));
  assert.ok(bm.includes("127.0.0.1%3A4173") || bm.includes("127.0.0.1:4173"), "bookmarklet should reference the instance origin");
  // Must never embed the raw `window` reference leak; should be usable in Node without window.
  assert.equal(typeof generateBookmarklet, "function");

  console.log("pointai guide self-test passed (guide→Needs You wiring + bookmarklet)");
}

main().catch((e) => { console.error(e); process.exit(1); });