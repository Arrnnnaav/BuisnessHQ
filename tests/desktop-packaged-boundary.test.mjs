import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

test("packaged desktop rejects hostile hosts and browser origins before registration or data access", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-packaged-boundary-"));
  const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
  let server;
  try {
    server = await startLocalServer({ executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root });
    const input = JSON.stringify({ name: "Boundary owner", email: "boundary@example.test", password: "Synthetic-boundary-password-2026" });
    const post = (headers = {}) => fetch(`${server.url}/api/auth/register`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: input });
    const withHost = (path, options = {}) => new Promise((resolveRequest, reject) => {
      const req = request(`${server.url}${path}`, { ...options, headers: { ...options.headers, host: "attacker.example" } }, (res) => { res.resume(); res.on("end", () => resolveRequest(res.statusCode)); });
      req.on("error", reject); req.end(options.body);
    });
    assert.equal(await withHost("/api/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: input }), 421);
    assert.equal((await post({ origin: "https://attacker.example" })).status, 403);
    assert.equal((await (await fetch(`${server.url}/api/auth/status`)).json()).initialized, false);
    const registration = await post();
    assert.equal(registration.status, 201);
    const token = (await registration.json()).session.token;
    assert.equal((await fetch(`${server.url}/api/state`, { headers: { authorization: `Bearer ${token}`, origin: "https://attacker.example" } })).status, 403);
    assert.equal(await withHost("/api/state", { headers: { authorization: `Bearer ${token}` } }), 421);
    const state = await fetch(`${server.url}/api/state`, { headers: { authorization: `Bearer ${token}`, origin: server.url } });
    assert.equal(state.status, 200);
    assert.equal(state.headers.get("x-content-type-options"), "nosniff");
    assert.match(state.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  } finally {
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
