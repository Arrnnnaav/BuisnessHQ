import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { request } from "node:http";
import { test } from "node:test";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { connect } from "node:net";
import { pathToFileURL } from "node:url";
import { externalHttpUrl, startLocalServer } from "./server-lifecycle.mjs";
import { writeStartupDiagnostic } from "./startup-diagnostic.mjs";
import { backupAndRestart } from "./backup-flow.mjs";

function processMock() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = false;
  child.exitCode = null;
  child.kill = () => { child.killed = true; };
  child.connected = true;
  child.send = (message) => { child.message = message; };
  return child;
}

test("desktop starts the server on an isolated loopback port and stops it gracefully", async () => {
  const child = processMock();
  let options;
  const priorStorage = process.env.BUSINESSOS_STORAGE;
  process.env.BUSINESSOS_STORAGE = "postgres";
  let pending;
  try {
    pending = startLocalServer({ executable: "electron.exe", script: "server.mjs", appRoot: "C:/app", dataRoot: "C:/user/data", spawnProcess: (_exe, _args, value) => { options = value; return child; } });
  } finally {
    if (priorStorage === undefined) delete process.env.BUSINESSOS_STORAGE;
    else process.env.BUSINESSOS_STORAGE = priorStorage;
  }
  child.stdout.emit("data", "BusinessOS dashboard: http://127.0.0.1:54321\n");
  const server = await pending;
  assert.equal(server.url, "http://127.0.0.1:54321");
  assert.equal(options.env.HOST, "127.0.0.1");
  assert.equal(options.env.PORT, "0");
  assert.equal(options.env.BUSINESSOS_DESKTOP_MODE, "1");
  assert.equal(options.env.BUSINESSOS_DATA_ROOT, "C:/user/data");
  assert.equal(options.env.BUSINESSOS_STORAGE, "json");
  const stopping = server.stop();
  assert.deepEqual(child.message, { type: "businessos.shutdown" });
  assert.equal(child.killed, false);
  child.exitCode = 0;
  child.emit("exit", 0);
  await stopping;
});

test("real local server stops with an idle HTTP connection and releases its workspace for restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-desktop-restart-"));
  let server;
  try {
    for (let iteration = 0; iteration < 3; iteration++) {
      server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root });
      const response = await fetch(`${server.url}/api/auth/status`);
      assert.equal(response.status, 200);
      assert.equal(typeof (await response.json()).initialized, "boolean");
      const child = server.child;
      await server.stop();
      assert.equal(child.exitCode, 0, "the server must confirm a clean exit");
      server = null;
    }
  } finally {
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("real local server releases a client stalled before completing HTTP headers", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-desktop-partial-request-"));
  let server, socket;
  try {
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root, stopGraceMs: 500, stopForceMs: 2000 });
    socket = connect({ host: "127.0.0.1", port: Number(new URL(server.url).port) });
    await new Promise((resolveConnected, reject) => { socket.once("connect", resolveConnected); socket.once("error", reject); });
    socket.write("GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\n");
    const child = server.child;
    await server.stop();
    assert.equal(child.exitCode, 0, "shutdown must not require forcibly terminating the server");
    server = null;
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root });
    assert.equal((await fetch(`${server.url}/api/auth/status`)).status, 200);
  } finally {
    socket?.destroy();
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("shutdown releases incomplete headers on a reused keep-alive connection", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-desktop-reused-connection-"));
  let server, socket;
  try {
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root, stopGraceMs: 500, stopForceMs: 2000 });
    socket = connect({ host: "127.0.0.1", port: Number(new URL(server.url).port) });
    await new Promise((ok, fail) => { socket.once("connect", ok); socket.once("error", fail); });
    const response = new Promise((ok, fail) => {
      let data = "";
      const timer = setTimeout(() => fail(new Error("First response timed out")), 3000);
      socket.on("data", (chunk) => { data += chunk.toString(); if (data.includes("\r\n0\r\n\r\n")) { clearTimeout(timer); ok(data); } });
    });
    socket.write(`GET /api/auth/status HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\nConnection: keep-alive\r\n\r\n`);
    assert.match(await response, /^HTTP\/1\.1 200 /);
    socket.write(`GET /api/health HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\n`);
    await new Promise((done) => setTimeout(done, 50));
    const child = server.child;
    await server.stop();
    assert.equal(child.exitCode, 0, "a reused connection with incomplete headers must not force termination");
    server = null;
  } finally {
    socket?.destroy();
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("shutdown lets an accepted registration on a reused connection finish and persists it before exit", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-desktop-active-request-"));
  let server, socket;
  try {
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root, stopGraceMs: 4000, stopForceMs: 2000 });
    socket = connect({ host: "127.0.0.1", port: Number(new URL(server.url).port) });
    await new Promise((resolveConnected, reject) => { socket.once("connect", resolveConnected); socket.once("error", reject); });
    const firstResponse = new Promise((ok, fail) => {
      let data = "";
      const timer = setTimeout(() => fail(new Error("First response timed out")), 3000);
      const onData = (chunk) => { data += chunk.toString(); if (data.includes("\r\n0\r\n\r\n")) { clearTimeout(timer); socket.off("data", onData); ok(data); } };
      socket.on("data", onData);
    });
    socket.write(`GET /api/auth/status HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\nConnection: keep-alive\r\n\r\n`);
    assert.match(await firstResponse, /^HTTP\/1\.1 200 /);
    const body = JSON.stringify({ name: "Test Owner", email: "drain@example.test", password: "synthetic-password-2026" });
    socket.write(`POST /api/auth/register HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body.slice(0, 10)}`);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    let response = "";
    socket.on("data", (chunk) => { response += chunk.toString(); });
    const stopped = server.stop();
    socket.write(body.slice(10));
    await stopped;
    assert.match(response, /^HTTP\/1\.1 201 /);
    const state = JSON.parse(await readFile(join(root, "auth.json"), "utf8"));
    assert.ok(state.users.some((user) => user.email === "drain@example.test"));
    server = null;
  } finally {
    socket?.destroy();
    if (server) await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});

test("shutdown does not wait out keep-alive after an in-flight request finishes", async () => {
  // Browsers keep connections alive. Before the fix the open socket held the
  // server past the grace period and the shell reported an unclean stop.
  const root = await mkdtemp(join(tmpdir(), "bos-desktop-keepalive-"));
  let server, socket;
  try {
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root, stopGraceMs: 2000, stopForceMs: 2000 });
    socket = connect({ host: "127.0.0.1", port: Number(new URL(server.url).port) });
    await new Promise((resolveConnected, reject) => { socket.once("connect", resolveConnected); socket.once("error", reject); });
    socket.on("error", () => {});
    const body = JSON.stringify({ name: "Test Owner", email: "keepalive@example.test", password: "synthetic-password-2026" });
    socket.write(`POST /api/auth/register HTTP/1.1\r\nHost: ${new URL(server.url).host}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body.slice(0, 10)}`);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    let response = "";
    socket.on("data", (chunk) => { response += chunk.toString(); });
    const stopped = server.stop();
    socket.write(body.slice(10));
    await stopped;
    assert.match(response, /^HTTP\/1\.1 201 /);
    server = null;
  } finally {
    socket?.destroy();
    if (server) await server.stop().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test("shutdown waits for a disconnected client's pending registration write", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-desktop-disconnected-write-"));
  let server, pendingRequest;
  try {
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root, stopGraceMs: 4000, stopForceMs: 2000,
      spawnProcess: (executable, args, options) => spawn(executable, ["--import", pathToFileURL(resolve("tests/fixtures/pause-auth-rename.mjs")).href, ...args], options) });
    await writeFile(join(root, "pause-auth-write"), "pause");
    const input = JSON.stringify({ name: "Test Owner", email: "disconnected@example.test", password: "synthetic-password-2026" });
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
    assert.equal(exitedEarly, false, "server must not report shutdown while the write is paused");
    assert.equal(child.exitCode, 0);
    assert.ok(JSON.parse(await readFile(join(root, "auth.json"), "utf8")).users.some((user) => user.email === "disconnected@example.test"));
    server = null;
  } finally {
    pendingRequest?.destroy();
    await writeFile(join(root, "release-auth-write"), "release").catch(() => {});
    if (server) await server.stop().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test("shutdown waits for an active background publishing task and starts no new one", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-desktop-background-"));
  let server;
  try {
    await writeFile(join(root, "gbp-posts.json"), JSON.stringify([{ ownerId: "test-owner", enabled: true, posts: [] }]));
    server = await startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root, stopGraceMs: 4000, stopForceMs: 2000,
      spawnProcess: (executable, args, options) => spawn(executable, ["--import", pathToFileURL(resolve("tests/fixtures/pause-gbp-tick.mjs")).href, ...args], { ...options, env: { ...options.env, BUSINESSOS_TEST_APP_ROOT: process.cwd() } }) });
    for (let attempt = 0; ; attempt++) {
      try { await access(join(root, "background-paused")); break; }
      catch { if (attempt >= 300) throw new Error("Background task did not start"); await new Promise((done) => setTimeout(done, 10)); }
    }
    const stopped = server.stop();
    const exitedEarly = await Promise.race([stopped.then(() => true), new Promise((done) => setTimeout(() => done(false), 300))]);
    await writeFile(join(root, "release-background"), "release");
    await stopped;
    assert.equal(exitedEarly, false, "server must wait for background work before reporting shutdown");
    assert.equal(await readFile(join(root, "background-complete"), "utf8"), "saved");
    assert.equal(await readFile(join(root, "background-starts"), "utf8"), "start\n", "shutdown must not schedule another tick");
    server = null;
  } finally {
    await writeFile(join(root, "release-background"), "release").catch(() => {});
    if (server) await server.stop().catch(() => {});
    await rm(root, { recursive: true, force: true });
  }
});

test("desktop fails closed if its server exits before binding", async () => {
  const child = processMock();
  const pending = startLocalServer({ executable: "electron.exe", script: "server.mjs", appRoot: "C:/app", dataRoot: "C:/user/data", spawnProcess: () => child });
  child.exitCode = 1;
  child.emit("exit", 1);
  await assert.rejects(pending, /stopped before startup/);
  assert.equal(child.message, undefined);
});

test("forced shutdown waits for exit but does not authorize a backup", async () => {
  const child = processMock();
  const pending = startLocalServer({ executable: "electron.exe", script: "server.mjs", appRoot: "C:/app", dataRoot: "C:/user/data", spawnProcess: () => child, stopGraceMs: 5, stopForceMs: 100 });
  child.stdout.emit("data", "BusinessOS dashboard: http://127.0.0.1:54321\n");
  const server = await pending;
  let archived = false;
  const backup = backupAndRestart({ stop: server.stop, backup: async () => { archived = true; }, restart: async () => {} });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(child.killed, true);
  assert.equal(archived, false, "kill request must not start a backup");
  child.emit("exit", null, "SIGTERM");
  await assert.rejects(backup, /did not stop cleanly/i);
  assert.equal(archived, false, "a forced exit must not be treated as a safe snapshot boundary");
});

test("shutdown fails if a forced server termination is never confirmed", async () => {
  const child = processMock();
  const pending = startLocalServer({ executable: "electron.exe", script: "server.mjs", appRoot: "C:/app", dataRoot: "C:/user/data", spawnProcess: () => child, stopGraceMs: 5, stopForceMs: 10 });
  child.stdout.emit("data", "BusinessOS dashboard: http://127.0.0.1:54321\n");
  const server = await pending;
  await assert.rejects(server.stop(), /could not confirm.*stopped/i);
  assert.equal(child.killed, true);
});

test("a server that already exited unexpectedly cannot authorize a backup", async () => {
  const child = processMock();
  const pending = startLocalServer({ executable: "electron.exe", script: "server.mjs", appRoot: "C:/app", dataRoot: "C:/user/data", spawnProcess: () => child });
  child.stdout.emit("data", "BusinessOS dashboard: http://127.0.0.1:54321\n");
  const server = await pending;
  child.exitCode = 1;
  let archived = false;
  await assert.rejects(backupAndRestart({ stop: server.stop, backup: async () => { archived = true; }, restart: async () => {} }), /did not stop cleanly/i);
  assert.equal(archived, false);
});

test("packaged desktop starts its child outside the ASAR archive", async () => {
  const child = processMock();
  let options;
  const pending = startLocalServer({ executable: "electron.exe", script: "C:/app/resources/app.asar/apps/server.mjs", appRoot: "C:/app/resources/app.asar", dataRoot: "C:/user/data", spawnProcess: (_exe, _args, value) => { options = value; return child; } });
  child.stdout.emit("data", "BusinessOS dashboard: http://127.0.0.1:54322\n");
  assert.equal((await pending).url, "http://127.0.0.1:54322");
  assert.equal(options.cwd, "C:/app/resources");
});

test("desktop explains an occupied data directory", async () => {
  const child = processMock();
  const pending = startLocalServer({ executable: "electron.exe", script: "server.mjs", appRoot: "C:/app", dataRoot: "C:/user/data", spawnProcess: () => child });
  child.stderr.emit("data", "Error: BusinessOS data directory is already in use: C:/user/data");
  child.exitCode = 1;
  child.emit("exit", 1);
  await assert.rejects(pending, (error) => /already open in another process/.test(error.message) && error.diagnosticCode === "DATA_IN_USE");
});

test("a real server reports an unreadable log without exposing its contents", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-audit-startup-"));
  try {
    await writeFile(join(root, "audit.jsonl"), "private-customer-record\n");
    await assert.rejects(startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root }), (error) => error.diagnosticCode === "AUDIT_UNREADABLE" && !error.message.includes("private-customer-record"));
    assert.equal(await readFile(join(root, "audit.jsonl"), "utf8"), "private-customer-record\n");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a real server refuses malformed account state without exposing or replacing it", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-auth-startup-"));
  try {
    const data = JSON.stringify({ privateCustomer: "sensitive information" });
    await writeFile(join(root, "auth.json"), data);
    await assert.rejects(startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root }), (error) => error.diagnosticCode === "AUTH_UNREADABLE" && !error.message.includes("sensitive information"));
    assert.equal(await readFile(join(root, "auth.json"), "utf8"), data);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a real server preserves account and owner data when a password hash is corrupt", async () => {
  for (const passwordHash of ["a".repeat(126), "g".repeat(128)]) {
    const root = await mkdtemp(join(tmpdir(), "bos-auth-hash-"));
    try {
      const account = JSON.stringify({ users: [{ id: "owner-1", email: "owner@example.test", salt: "legacy-salt", passwordHash }], sessions: [] });
      const ownerData = JSON.stringify([{ id: "task-1", tenantId: "owner-1", title: "Existing owner task" }]);
      await writeFile(join(root, "auth.json"), account);
      await writeFile(join(root, "tasks.json"), ownerData);
      await assert.rejects(startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root }).then(async (server) => { await server.stop(); throw new Error("Server accepted a corrupt password hash"); }), (error) => error.diagnosticCode === "AUTH_UNREADABLE");
      assert.equal(await readFile(join(root, "auth.json"), "utf8"), account);
      assert.equal(await readFile(join(root, "tasks.json"), "utf8"), ownerData);
    } finally { await rm(root, { recursive: true, force: true }); }
  }
});

test("a missing or empty account file does not turn existing owner data into a new workspace", async () => {
  for (const authState of [null, JSON.stringify({ users: [], sessions: [] })]) {
    const root = await mkdtemp(join(tmpdir(), "bos-auth-missing-"));
    try {
      const ownerData = JSON.stringify([{ id: "task-1", tenantId: "owner-1", title: "Existing owner task" }]);
      await writeFile(join(root, "tasks.json"), ownerData);
      if (authState) await writeFile(join(root, "auth.json"), authState);
      await assert.rejects(startLocalServer({ executable: process.execPath, script: resolve("apps/server.mjs"), appRoot: process.cwd(), dataRoot: root }), (error) => error.diagnosticCode === "AUTH_UNREADABLE");
      assert.equal(await readFile(join(root, "tasks.json"), "utf8"), ownerData);
      if (authState) assert.equal(await readFile(join(root, "auth.json"), "utf8"), authState);
      else await assert.rejects(readFile(join(root, "auth.json")), { code: "ENOENT" });
    } finally { await rm(root, { recursive: true, force: true }); }
  }
});

test("startup failure diagnostic does not include server output or sensitive paths", async () => {
  const child = processMock();
  const pending = startLocalServer({ executable: "electron.exe", script: "server.mjs", appRoot: "C:/app", dataRoot: "C:/user/data", spawnProcess: () => child });
  child.stderr.emit("data", "SECRET customer@example.test C:/private/file");
  child.exitCode = 1; child.emit("exit", 1);
  await assert.rejects(pending, (error) => error.diagnosticCode === "SERVER_EXITED" && !error.message.includes("SECRET"));
});

test("startup diagnostic stores only a fixed category and time", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-startup-diagnostic-"));
  try {
    const { path, code } = await writeStartupDiagnostic(root, { diagnosticCode: "DATA_IN_USE", message: "secret@example.test C:/private" });
    const saved = JSON.parse(await readFile(path, "utf8"));
    assert.equal(code, "DATA_IN_USE");
    assert.deepEqual(Object.keys(saved).sort(), ["code", "formatVersion", "time"]);
    assert.doesNotMatch(JSON.stringify(saved), /secret|private/);
    await writeStartupDiagnostic(root, { diagnosticCode: "secret-value" });
    assert.equal(JSON.parse(await readFile(path, "utf8")).code, "STARTUP_ERROR");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("desktop opens only external HTTPS links in the system browser", () => {
  const local = "http://127.0.0.1:4173";
  assert.equal(externalHttpUrl("https://accounts.google.com/o/oauth2/auth", local), "https://accounts.google.com/o/oauth2/auth");
  assert.equal(externalHttpUrl("http://example.com", local), null);
  assert.equal(externalHttpUrl("file:///C:/secret", local), null);
  assert.equal(externalHttpUrl("not a URL", local), null);
});
