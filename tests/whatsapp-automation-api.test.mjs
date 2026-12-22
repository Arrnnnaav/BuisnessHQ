import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("WhatsApp automation API authenticates, isolates consent and exports settings", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-wa-api-")); const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  try {
    const origin = await new Promise((resolve, reject) => { let output = ""; const timer = setTimeout(() => reject(new Error("Server startup timeout")), 15000); child.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } }); child.once("exit", () => reject(new Error("Server exited"))); });
    const call = async (path, { method = "GET", input, token } = {}) => { const response = await fetch(`${origin}${path}`, { method, headers: { ...(input ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}) }); return { status: response.status, data: await response.json() }; };
    const register = async (email) => call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-whatsapp-2026" } }); const first = await register("wa-one@example.test"), second = await register("wa-two@example.test"); const token = first.data.session.token, other = second.data.session.token;
    assert.equal((await call("/api/whatsapp-automation")).status, 401);
    const settings = { enabled: false, timezone: "Asia/Kolkata", quietHoursStart: 20, quietHoursEnd: 8, dailyLimit: 80, recipientDailyLimit: 2 }; assert.equal((await call("/api/whatsapp-automation/settings", { method: "PUT", token, input: settings })).status, 200);
    const consent = await call("/api/whatsapp-automation/consents", { method: "POST", token, input: { phone: "+919876543210", source: "signed form", purposes: ["utility"], capturedAt: "2026-11-27T10:00:00.000Z" } }); assert.equal(consent.status, 201);
    assert.equal((await call("/api/whatsapp-automation", { token: other })).data.consents.length, 0);
    const rejected = await call("/api/whatsapp-automation/messages", { method: "POST", token, input: { phone: "+919876543210", templateName: "unverified", language: "en", variables: [], sendAt: "2026-12-01T10:00:00.000Z", idempotencyKey: "api:1" } }); assert.equal(rejected.status, 400); assert.match(rejected.data.error, /approved/);
    const exported = await call("/api/workspace/export", { token }); assert.equal(exported.data.data.whatsAppAutomation.settings.dailyLimit, 80); assert.equal(exported.data.data.whatsAppAutomation.consents.length, 1);
  } finally { if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); }); await rm(root, { recursive: true, force: true }); }
});
