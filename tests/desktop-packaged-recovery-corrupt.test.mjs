import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { AuthService } from "../core/auth/auth-service.mjs";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

test("packaged server lets an owner replace a malformed recovery hash", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-packaged-recovery-"));
  const stateFile = join(root, "auth.json");
  const email = "owner@example.test"; const password = "synthetic-password-123";
  let server;
  try {
    const auth = new AuthService({ stateFile }); await auth.load();
    const owner = await auth.register({ name: "Owner", email, password });
    await auth.issueRecoveryCode(owner.user.id, password);
    const state = JSON.parse(await readFile(stateFile, "utf8"));
    state.users[0].recoveryCodeHash = "x".repeat(64);
    await writeFile(stateFile, JSON.stringify(state));
    const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
    server = await startLocalServer({ executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root });
    const post = (path, body, token) => fetch(`${server.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const login = await post("/api/auth/login", { email, password });
    assert.equal(login.status, 200);
    const signedIn = await login.json();
    assert.equal(signedIn.user.recoveryCodeConfigured, false);
    const issued = await post("/api/auth/recovery-code", { currentPassword: password }, signedIn.session.token);
    assert.equal(issued.status, 200);
    const recovery = await post("/api/auth/recover", { email, code: (await issued.json()).code, newPassword: "replacement-password-456" });
    assert.equal(recovery.status, 200);
  } finally {
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
