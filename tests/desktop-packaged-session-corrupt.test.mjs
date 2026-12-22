import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { AuthService } from "../core/auth/auth-service.mjs";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

test("packaged server accepts a valid owner account despite a damaged session", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-packaged-session-"));
  const stateFile = join(root, "auth.json");
  const email = "owner@example.test"; const password = "synthetic-password-123";
  let server;
  try {
    const auth = new AuthService({ stateFile }); await auth.load();
    const owner = await auth.register({ name: "Owner", email, password });
    const state = JSON.parse(await readFile(stateFile, "utf8"));
    state.sessions.push(null);
    const accountBytes = JSON.stringify(state);
    const tasks = JSON.stringify([{ id: "task-1", tenantId: owner.user.id, title: "Existing owner task", status: "open", source: "owner", createdAt: "2026-11-18T00:00:00.000Z" }]);
    await writeFile(stateFile, accountBytes);
    await writeFile(join(root, "tasks.json"), tasks);
    const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
    server = await startLocalServer({ executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root });
    assert.equal(await readFile(stateFile, "utf8"), accountBytes, "startup must leave the account file untouched");
    const login = await fetch(`${server.url}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
    assert.equal(login.status, 200);
    const token = (await login.json()).session.token;
    const response = await fetch(`${server.url}/api/tasks`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    assert.ok((await response.json()).some((task) => task.id === "task-1"));
    assert.equal(await readFile(join(root, "tasks.json"), "utf8"), tasks);
  } finally {
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
