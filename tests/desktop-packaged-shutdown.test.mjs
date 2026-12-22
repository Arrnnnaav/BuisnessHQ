import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { startLocalServer } from "../apps/desktop/server-lifecycle.mjs";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

test("packaged server releases incomplete headers on new and reused connections and drains an accepted write", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-packaged-shutdown-"));
  const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
  const options = { executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root, stopGraceMs: 4000, stopForceMs: 5000 };
  let server, socket;
  const open = async () => {
    const connection = connect({ host: "127.0.0.1", port: Number(new URL(server.url).port) });
    await new Promise((ok, fail) => { connection.once("connect", ok); connection.once("error", fail); });
    return connection;
  };
  try {
    server = await startLocalServer(options);
    socket = await open();
    socket.write("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\n");
    let child = server.child;
    await server.stop();
    assert.equal(child.exitCode, 0, "an incomplete first request must not require a forced exit");
    socket.destroy(); socket = null; server = null;

    server = await startLocalServer(options);
    socket = await open();
    const firstResponse = new Promise((ok, fail) => {
      let data = "";
      const timer = setTimeout(() => fail(new Error("First response timed out")), 3000);
      socket.on("data", (chunk) => { data += chunk.toString(); if (data.includes("\r\n0\r\n\r\n")) { clearTimeout(timer); ok(data); } });
    });
    socket.write(`GET /api/auth/status HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\nConnection: keep-alive\r\n\r\n`);
    assert.match(await firstResponse, /^HTTP\/1\.1 200 /);
    socket.write(`GET /api/health HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\n`);
    await new Promise((done) => setTimeout(done, 50));
    child = server.child;
    await server.stop();
    assert.equal(child.exitCode, 0, "a reused connection with incomplete headers must not force an exit");
    socket.destroy(); socket = null; server = null;

    server = await startLocalServer(options);
    socket = await open();
    const body = JSON.stringify({ name: "Test Owner", email: "packaged-drain@example.test", password: "synthetic-password-2026" });
    socket.write(`POST /api/auth/register HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body.slice(0, 10)}`);
    await new Promise((done) => setTimeout(done, 100));
    let response = "";
    socket.on("data", (chunk) => { response += chunk.toString(); });
    child = server.child;
    const stopped = server.stop();
    socket.write(body.slice(10));
    await stopped;
    assert.equal(child.exitCode, 0);
    assert.match(response, /^HTTP\/1\.1 201 /);
    assert.ok(JSON.parse(await readFile(join(root, "auth.json"), "utf8")).users.some((user) => user.email === "packaged-drain@example.test"));
    server = null;
  } finally {
    socket?.destroy();
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("packaged server drains a disconnected client's pending write before exit", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-packaged-disconnected-"));
  const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
  let server, pendingRequest;
  try {
    server = await startLocalServer({ executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root, stopGraceMs: 4000, stopForceMs: 5000,
      spawnProcess: (executable, args, options) => spawn(executable, ["--import", pathToFileURL(resolve("tests/fixtures/pause-auth-rename.mjs")).href, ...args], options) });
    await writeFile(join(root, "pause-auth-write"), "pause");
    const input = JSON.stringify({ name: "Test Owner", email: "packaged-disconnected@example.test", password: "synthetic-password-2026" });
    pendingRequest = request(`${server.url}/api/auth/register`, { method: "POST", headers: { "content-type": "application/json", "content-length": Buffer.byteLength(input) } });
    pendingRequest.on("error", () => {});
    pendingRequest.end(input);
    for (let attempt = 0; ; attempt++) {
      try { await access(join(root, "auth-write-paused")); break; }
      catch { if (attempt >= 300) throw new Error("Registration did not reach the paused write"); await new Promise((done) => setTimeout(done, 10)); }
    }
    pendingRequest.destroy();
    await new Promise((done) => setTimeout(done, 100));
    const child = server.child;
    const stopped = server.stop();
    const exitedEarly = await Promise.race([stopped.then(() => true), new Promise((done) => setTimeout(() => done(false), 300))]);
    await writeFile(join(root, "release-auth-write"), "release");
    await stopped;
    assert.equal(exitedEarly, false, "packaged server must wait for the pending write");
    assert.equal(child.exitCode, 0);
    assert.ok(JSON.parse(await readFile(join(root, "auth.json"), "utf8")).users.some((user) => user.email === "packaged-disconnected@example.test"));
    server = null;
  } finally {
    pendingRequest?.destroy();
    await writeFile(join(root, "release-auth-write"), "release").catch(() => {});
    if (server) await server.stop().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test("packaged server waits for background publishing before exit", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-packaged-background-"));
  const appRoot = resolve("dist-desktop/win-unpacked/resources/app.asar");
  let server;
  try {
    await writeFile(join(root, "gbp-posts.json"), JSON.stringify([{ ownerId: "test-owner", enabled: true, posts: [] }]));
    server = await startLocalServer({ executable: resolve("dist-desktop/win-unpacked/BusinessOS.exe"), script: join(appRoot, "apps/server.mjs"), appRoot, dataRoot: root, stopGraceMs: 4000, stopForceMs: 5000,
      spawnProcess: (executable, args, options) => spawn(executable, ["--import", pathToFileURL(resolve("tests/fixtures/pause-gbp-tick.mjs")).href, ...args], { ...options, env: { ...options.env, BUSINESSOS_TEST_APP_ROOT: appRoot } }) });
    for (let attempt = 0; ; attempt++) {
      try { await access(join(root, "background-paused")); break; }
      catch { if (attempt >= 300) throw new Error("Background task did not start"); await new Promise((done) => setTimeout(done, 10)); }
    }
    const stopped = server.stop();
    const exitedEarly = await Promise.race([stopped.then(() => true), new Promise((done) => setTimeout(() => done(false), 300))]);
    await writeFile(join(root, "release-background"), "release");
    try { await stopped; }
    catch (error) {
      const markers = await Promise.all(["background-starts", "background-paused", "release-background", "background-complete"].map(async (name) => `${name}=${await readFile(join(root, name), "utf8").then((value) => JSON.stringify(value), () => "missing")}`));
      let probe = "alive";
      try { process.kill(server.child.pid, 0); } catch (failure) { probe = failure.code ?? "unknown"; }
      throw new Error(`${error.message} (${markers.join(", ")}; pid=${server.child.pid}; probe=${probe}; exit=${server.child.exitCode}; signal=${server.child.signalCode})`, { cause: error });
    }
    assert.equal(exitedEarly, false, "packaged server must wait for background work");
    assert.equal(await readFile(join(root, "background-complete"), "utf8"), "saved");
    assert.equal(await readFile(join(root, "background-starts"), "utf8"), "start\n");
    server = null;
  } finally {
    await writeFile(join(root, "release-background"), "release").catch(() => {});
    if (server) await server.stop().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});
