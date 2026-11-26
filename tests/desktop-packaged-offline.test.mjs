import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

test("packaged local workspace keeps contacts and tasks across restart with outbound network blocked", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-offline-"));
  const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
  const options = { executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root,
    spawnProcess: (executable, args, settings) => spawn(executable, ["--import", pathToFileURL(resolve("tests/fixtures/block-outbound.mjs")).href, ...args], settings) };
  let server;
  try {
    server = await startLocalServer(options);
    const call = async (path, { token, input } = {}) => {
      const response = await fetch(`${server.url}${path}`, { method: input === undefined ? "GET" : "POST", headers: { ...(input === undefined ? {} : { "content-type": "application/json" }), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input === undefined ? {} : { body: JSON.stringify(input) }) });
      const data = await response.json();
      assert.ok(response.ok, `${path}: ${response.status}`);
      return data;
    };
    const login = { email: "offline@example.test", password: "Synthetic-offline-password-2026" };
    const token = (await call("/api/auth/register", { input: { ...login, name: "Offline owner" } })).session.token;
    await call("/api/apps/crm/install", { token, input: {} });
    await call("/api/customer-work/contacts", { token, input: { name: "Offline customer" } });
    await call("/api/tasks", { token, input: { title: "Offline follow-up" } });
    await server.stop(); server = await startLocalServer(options);
    const nextToken = (await call("/api/auth/login", { input: login })).session.token;
    assert.ok((await call("/api/customer-work/contacts", { token: nextToken })).some((item) => item.name === "Offline customer"));
    assert.ok((await call("/api/tasks", { token: nextToken })).some((item) => item.title === "Offline follow-up"));
  } finally {
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
