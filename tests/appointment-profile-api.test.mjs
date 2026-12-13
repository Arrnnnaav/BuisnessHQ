import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";

test("profile updates cannot overtake a guarded appointment write", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-appointment-zone-"));
  let server;
  try {
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root,
      spawnProcess: (exe, args, settings) => spawn(exe, ["--import", pathToFileURL(resolve("tests/fixtures/pause-appointment-write.mjs")).href, ...args], settings) });
    const call = (path, method, input, token) => fetch(`${server.url}${path}`, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}), signal: AbortSignal.timeout(10000) });
    const registration = await call("/api/auth/register", "POST", { name: "Owner", email: "owner@example.test", password: "synthetic-password-123" });
    const token = (await registration.json()).session.token;
    assert.equal((await call("/api/apps/crm/install", "POST", {}, token)).status, 201);
    assert.equal((await call("/api/profile", "PUT", { timezone: "America/Los_Angeles" }, token)).status, 200);
    const contact = await (await call("/api/customer-work/contacts", "POST", { name: "Customer" }, token)).json();
    const input = { title: "Meeting", contactId: contact.id, startAt: "2027-12-02T18:00:00.000Z", endAt: "2027-12-02T19:00:00.000Z", expectedTimeZone: "America/Los_Angeles" };
    const appointment = call("/api/customer-work/appointments", "POST", input, token);
    const waitFor = async (name) => { for (let i = 0; i < 500; i++) { try { await access(join(root, name)); return; } catch { await new Promise((resolve) => setTimeout(resolve, 10)); } } throw new Error(`Missing synthetic marker: ${name}`); };
    await waitFor("appointment-waiting");
    let updateFinished = false;
    const update = call("/api/profile", "PUT", { timezone: "America/New_York" }, token).then((response) => { updateFinished = true; return response; });
    await waitFor("profile-update-entered");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(updateFinished, false, "profile update must wait for the appointment write");
    await writeFile(join(root, "appointment-release"), "release");
    const created = await appointment; assert.equal(created.status, 201); assert.equal((await created.json()).startAt, input.startAt);
    assert.equal((await update).status, 200);
    const stale = await call("/api/customer-work/appointments", "POST", { ...input, title: "Stale" }, token);
    assert.equal(stale.status, 409);
    assert.equal((await (await call("/api/customer-work/appointments", "GET", null, token)).json()).length, 1);
  } finally { await writeFile(join(root, "appointment-release"), "release").catch(() => {}); if (server) await server.stop().catch(() => {}); await rm(root, { recursive: true, force: true }); }
});
