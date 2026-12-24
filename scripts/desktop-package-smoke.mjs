import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const resources = resolve("dist-desktop/win-unpacked/resources");
const executable = resolve("dist-desktop/win-unpacked/BusinessOS.exe");
const script = join(resources, "app.asar", "apps/server.mjs");
await access(executable);
await access(join(resources, "app.asar"));
const dataRoot = await mkdtemp(join(tmpdir(), "businessos-packaged-smoke-"));
const child = spawn(executable, [script], {
  cwd: resources,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe", "ipc"],
  env: { ...process.env, ...(process.env.BUSINESSOS_PACKAGE_TEST_MISSING_REACH === "1" ? { PATH: join(process.env.SystemRoot ?? "C:/Windows", "System32") } : {}), ELECTRON_RUN_AS_NODE: "1", HOST: "127.0.0.1", PORT: "0", BUSINESSOS_DATA_ROOT: dataRoot, BUSINESSOS_STORAGE: "json", BUSINESSOS_DEVELOPER_MODE: "0", BUSINESSOS_DESKTOP_MODE: "1", BUSINESSOS_EXPERIMENTAL_CUSTOMER_SYNC: process.env.BUSINESSOS_PACKAGE_TEST_EXPERIMENTAL_SYNC === "1" ? "1" : "0", BUSINESSOS_EXPERIMENTAL_TASK_SYNC: process.env.BUSINESSOS_PACKAGE_TEST_EXPERIMENTAL_TASK_SYNC === "1" ? "1" : "0" },
});

try {
  let errors = "";
  child.stderr.on("data", (chunk) => { errors = (errors + chunk).slice(-4000); });
  const url = await new Promise((resolveReady, reject) => {
    const timer = setTimeout(() => reject(new Error(`Packaged server startup timed out: ${errors}`)), 30000);
    let output = "";
    child.stdout.on("data", (chunk) => {
      output = (output + chunk).slice(-2000);
      const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(timer); resolveReady(match[1]); }
    });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Packaged server exited ${code}: ${errors}`)); });
  });
  const response = await fetch(`${url}/api/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
  const dashboard = await fetch(url);
  assert.equal(dashboard.status, 200);
  assert.match(dashboard.headers.get("content-security-policy") ?? "", /script-src 'self'/);
  assert.match(dashboard.headers.get("content-security-policy") ?? "", /connect-src 'self'/);
  const post = (path, body, token) => fetch(`${url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  assert.equal((await post("/api/crm/research-search", { query: "example" })).status, 401, "packaged research search must require sign-in");
  const registration = await post("/api/auth/register", { name: "Package test", email: "package@example.test", password: "Package-test-password-2026" });
  assert.equal(registration.status, 201);
  const token = (await registration.json()).session.token;
  const syncRequest = await post("/api/customer-sync/request", { peerId: "synthetic-device", includeProjects: true }, token);
  if (process.env.BUSINESSOS_PACKAGE_TEST_EXPERIMENTAL_SYNC === "1") {
    assert.equal(syncRequest.status, 200);
    const request = await syncRequest.json();
    assert.ok(request.deviceId); assert.ok(request.transfer);
    const state = await (await fetch(`${url}/api/customer-sync/status`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(state.state, "request-pending"); assert.equal(state.includeProjects, true);
  } else assert.equal(syncRequest.status, 404, "customer sync actions must be disabled by default");
  const taskRequest = await post("/api/task-sync/request", { peerId: "synthetic-device" }, token);
  if (process.env.BUSINESSOS_PACKAGE_TEST_EXPERIMENTAL_TASK_SYNC === "1") {
    assert.equal(taskRequest.status, 200);
    const request = await taskRequest.json();
    assert.ok(request.deviceId); assert.ok(request.transfer);
    const state = await (await fetch(`${url}/api/task-sync/status`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(state.request.state, "pending");
  } else assert.equal(taskRequest.status, 404, "task sync actions must be disabled by default");
  const builtIn = await (await fetch(`${url}/api/built-in-ai`, { headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(builtIn.supported, true, "the AI engine must be packaged beside app.asar"); assert.equal(builtIn.installed, false);
  const engine = join(resources, "ai-engine");
  execFileSync(join(engine, "llama-server.exe"), ["--version"], { stdio: "ignore", windowsHide: true, timeout: 30000 });
  for (const file of ["msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll", "LICENSE-llama.cpp"]) await access(join(engine, file));
  assert.equal((await post("/api/apps/crm/install", {}, token)).status, 201);
  const invalidSearch = await post("/api/crm/research-search", { query: "--help" }, token);
  assert.equal(invalidSearch.status, 400, "packaged research search must reject command options as queries");
  if (process.env.BUSINESSOS_PACKAGE_TEST_MISSING_REACH === "1") {
    const failure = await post("/api/crm/research-search", { query: "private test query" }, token);
    assert.equal(failure.status, 503, "missing Agent Reach must produce a useful error");
    const state = await (await fetch(`${url}/api/state`, { headers: { authorization: `Bearer ${token}` } })).json();
    const event = state.audit.find((item) => item.action === "crm.research-search-unavailable");
    assert.ok(event, "unavailable search must be visible in workspace activity");
    assert.doesNotMatch(JSON.stringify(event), /private test query/);
  }
  if (process.env.BUSINESSOS_PACKAGE_LIVE_RESEARCH === "1") {
    const liveSearch = await post("/api/crm/research-search", { query: "local print shop Jaipur" }, token);
    assert.equal(liveSearch.status, 200, "packaged research search must reach Agent Reach");
    const data = await liveSearch.json();
    assert.ok(data.results.length > 0, "live search must return at least one usable result");
    assert.ok(data.results.every((result) => result.url.startsWith("https://")));
    console.log(`packaged Agent Reach search returned ${data.results.length} usable results`);
  }
  console.log("packaged desktop server smoke test passed");
} finally {
  if (child.exitCode === null) {
    await new Promise((resolveStopped) => {
      const timer = setTimeout(() => { child.kill(); resolveStopped(); }, 5000);
      child.once("exit", () => { clearTimeout(timer); resolveStopped(); });
      if (child.connected) child.send({ type: "businessos.shutdown" }, (error) => { if (error) child.kill(); });
      else child.kill();
    });
  }
  await rm(dataRoot, { recursive: true, force: true });
}
