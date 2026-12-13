import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";

test("desktop sync status remains private to its owner after restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-sync-status-api-"));
  let child;
  const start = async (desktop) => {
    child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", BUSINESSOS_DESKTOP_MODE: desktop ? "1" : "0", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
    return new Promise((resolve, reject) => {
      let output = "";
      const timer = setTimeout(() => reject(new Error(`Server startup timed out: ${output}`)), 15000);
      child.stderr.on("data", (chunk) => { output += chunk; });
      child.stdout.on("data", (chunk) => { output += chunk; const url = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/)?.[1]; if (url) { clearTimeout(timer); resolve(url); } });
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
      child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Server exited before startup: ${code}`)); });
    });
  };
  const stop = async () => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const current = child;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { current.kill(); reject(new Error("Server did not stop")); }, 10000);
      current.once("exit", () => { clearTimeout(timer); resolve(); });
      current.send({ type: "businessos.shutdown" }, (error) => { if (error) { clearTimeout(timer); reject(error); } });
    });
  };
  try {
    // Desktop mode allows one owner; create both tenants in server mode first.
    let origin = await start(false);
    const register = async (email) => {
      const response = await fetch(`${origin}/api/auth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Owner", email, password: "synthetic-password-123" }) });
      assert.equal(response.status, 201); return response.json();
    };
    const first = await register("first-sync@example.test"), second = await register("second-sync@example.test");
    await stop();
    const store = new CustomerWorkStore({ stateFile: join(root, "customer-work.json") }); await store.load();
    await store.create(first.user.id, "contacts", { name: "Private customer" });
    const challenge = await store.issueCustomerSyncChallenge(first.user.id, "other-device", { includeProjects: true });
    origin = await start(true);
    const get = (token) => fetch(`${origin}/api/customer-sync/status`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    assert.equal((await get()).status, 401);
    const result = await (await get(first.session.token)).json();
    assert.deepEqual(result, { state: "request-pending", deviceId: challenge.deviceId, peerId: "other-device", includeProjects: true, expiresAt: challenge.expiresAt });
    assert.doesNotMatch(JSON.stringify(result), /Private customer|token|baseHash|challenge/);
    assert.deepEqual(await (await get(second.session.token)).json(), { state: "unpaired" });
    await stop();
    await store.initializeCustomerSyncPair(first.user.id, { deviceId: challenge.deviceId, peerId: "other-device", key: Buffer.alloc(32, 7), challengeToken: challenge.token, includeProjects: true });
    origin = await start(true);
    const paired = await (await get(first.session.token)).json();
    assert.deepEqual(paired, { state: "paired", deviceId: challenge.deviceId, peerId: "other-device", includeProjects: true, verified: false, epoch: 0, sent: false, received: false, checkpointPrepared: false, invitationRetryAvailable: false });
    assert.doesNotMatch(JSON.stringify(paired), /Private customer|keyHash|keyRef|baseHash|ciphertext/);
    assert.deepEqual(await (await get(second.session.token)).json(), { state: "unpaired" });
    await stop();
    origin = await start(false);
    assert.equal((await get(first.session.token)).status, 404, "sync status must not be exposed by the hosted server");
  } finally { await stop(); await rm(root, { recursive: true, force: true }); }
});
