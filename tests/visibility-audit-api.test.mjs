import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("visibility saves and deletions report committed work when event logging fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-visibility-audit-"));
  const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  try {
    const origin = await new Promise((resolve, reject) => {
      let output = ""; const timer = setTimeout(() => reject(new Error("Server startup timeout")), 15000);
      child.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
      child.once("exit", () => { clearTimeout(timer); reject(new Error("Server exited before startup")); });
    });
    const post = (path, input, token, method = "POST") => fetch(`${origin}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(input) });
    const registration = await post("/api/auth/register", { name: "Owner", email: "visibility-audit@example.test", password: "Synthetic-visibility-password-2026" });
    const token = (await registration.json()).session.token;
    await mkdir(join(root, "audit.jsonl"));
    const input = { prompt: "Who prints cards?", engine: "Search", locale: "Pune", context: "Public search", checkedAt: new Date().toISOString(), evidence: "Synthetic observation", citations: [], brandMentioned: null, answerCorrect: null };
    const question = await post("/api/seo/visibility/prompts", input, token);
    assert.equal(question.status, 201); const savedQuestion = await question.json(); assert.match(savedQuestion.auditWarning, /saved.*event log/i);
    const observation = await post("/api/seo/visibility", input, token);
    assert.equal(observation.status, 201); const saved = await observation.json(); assert.match(saved.auditWarning, /saved.*event log/i);
    for (const path of [`/api/seo/visibility/prompts/${savedQuestion.id}`, `/api/seo/visibility/${saved.id}`]) {
      const deleted = await post(path, {}, token, "DELETE"); assert.equal(deleted.status, 200); assert.match((await deleted.json()).auditWarning, /saved.*event log/i);
    }
    const state = await (await fetch(`${origin}/api/seo/visibility`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(state.prompts.length, 0); assert.equal(state.records.length, 0);
  } finally {
    if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); });
    await rm(root, { recursive: true, force: true });
  }
});
