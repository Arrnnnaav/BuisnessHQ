import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dataRoot = await mkdtemp(join(tmpdir(), "businessos-guide-api-"));
const child = spawn(process.execPath, ["apps/server.mjs"], {
  env: { ...process.env, BUSINESSOS_DATA_ROOT: dataRoot, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
child.stderr.on("data", (chunk) => { output += chunk; });
try {
  const origin = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server startup timed out: ${output}`)), 15000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const address = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (address) { clearTimeout(timer); resolve(address); }
    });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Server exited (${code}): ${output}`)); });
  });
  const post = async (path, input, token) => {
    const response = await fetch(`${origin}${path}`, {
      method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(input), signal: AbortSignal.timeout(10000),
    });
    return { status: response.status, data: await response.json() };
  };
  const first = await post("/api/auth/register", { name: "First", email: "first@example.test", password: "test-password-123" });
  const second = await post("/api/auth/register", { name: "Second", email: "second@example.test", password: "test-password-123" });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  const token = first.data.session.token;
  const otherToken = second.data.session.token;
  const procedure = await post("/api/brain", { type: "procedure", key: "Follow up a lead", value: "Review enquiry, then reply.", source: "owner process" }, token);
  assert.equal(procedure.status, 201);
  assert.equal((await post(`/api/brain/${procedure.data.id}/retire`, {}, otherToken)).status, 404);
  assert.equal((await post(`/api/brain/${procedure.data.id}/revise`, { key: "Follow up a lead", value: "Reply next day.", expectedUpdatedAt: procedure.data.updatedAt }, otherToken)).status, 404);
  assert.equal((await post(`/api/brain/${procedure.data.id}/revise`, { key: "Follow up a lead", value: "Reply next day.", expectedUpdatedAt: "stale" }, token)).status, 409);
  const revised = await post(`/api/brain/${procedure.data.id}/revise`, { key: "Follow up a lead", value: "Reply by the next business day.", source: "owner review", expectedUpdatedAt: procedure.data.updatedAt }, token);
  assert.equal(revised.status, 201);
  assert.equal(revised.data.version, 2);
  assert.equal(revised.data.supersedes, procedure.data.id);
  assert.equal((await post("/api/brain/resolve", { query: "follow up lead", types: ["procedure"] }, token)).data.records[0].id, revised.data.id);
  assert.equal((await post(`/api/brain/${revised.data.id}/retire`, {}, token)).data.status, "retired");
  assert.equal((await post("/api/brain/resolve", { query: "follow up lead", types: ["procedure"] }, token)).data.records.length, 0);
  const started = await post("/api/guide/external/start", { playbookId: "search-console", tenantId: second.data.user.id }, token);
  assert.equal(started.status, 201);
  assert.equal(started.data.tenantId, first.data.user.id, "Client input cannot choose the owning tenant");
  const sessionId = started.data.id;
  for (const action of ["observe", "advance", "complete"]) {
    assert.equal((await post(`/api/guide/external/${sessionId}/${action}`, { goal: "Settings" }, otherToken)).status, 404);
    assert.equal((await post(`/api/pointai/external/${action}`, { sessionId, goal: "Settings" }, otherToken)).status, 404);
  }
  const observed = await post(`/api/guide/external/${sessionId}/observe`, {
    goal: "Settings", elements: [{ i: 0, tag: "button", text: "Settings", value: "do-not-store" }],
  }, token);
  assert.equal(observed.status, 200);
  assert.equal(observed.data.elements[0].value, undefined);
  assert.equal(typeof observed.data.match.confidence, "string", "Async matcher result must be resolved before JSON serialization");
  assert.equal((await post("/api/pointai/external/advance", { sessionId }, token)).status, 200);
  const completed = await post("/api/pointai/external/complete", { sessionId }, token);
  assert.equal(completed.data.status, "completed");
  assert.equal((await post("/api/pointai/external/complete", { sessionId }, token)).data.step, completed.data.step);
  for (const platform of ["meta", "openai-ads"]) {
    const denied = await post(`/api/${platform}/campaigns`, { name: "No spend" }, token);
    assert.equal(denied.status, 409);
    assert.equal(denied.data.code, "ads.writes_disabled");
    assert.equal((await post(`/api/${platform}/webhook`, {})).status, 503);
  }
  console.log("guide API self-test passed (two users, both route families, real matcher, preview boundaries)");
} finally {
  const stopped = new Promise((resolve) => { if (child.exitCode !== null || child.signalCode !== null) resolve(); else child.once("exit", resolve); });
  child.kill();
  await stopped;
  await rm(dataRoot, { recursive: true, force: true });
}
