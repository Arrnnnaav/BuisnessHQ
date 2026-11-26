import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const state = await mkdtemp(join(tmpdir(), "businessos-operator-review-"));
const token = randomBytes(32).toString("hex");
const child = spawn(process.execPath, ["operator/server.mjs"], {
  cwd: root,
  env: { ...process.env, OPERATOR_HOST: "127.0.0.1", OPERATOR_PORT: "0", OPERATOR_DATA_ROOT: state, OPERATOR_TOKEN: token },
  stdio: ["ignore", "pipe", "pipe"],
});

try {
  const origin = await new Promise((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => reject(new Error(`Operator did not start: ${output.slice(-1000)}`)), 10_000);
    const finish = (error, value) => { clearTimeout(timeout); error ? reject(error) : resolve(value); };
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/BusinessOS Operator: (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) finish(null, match[1]);
    });
    child.stderr.on("data", (chunk) => { output += chunk.toString(); });
    child.once("exit", (code) => finish(new Error(`Operator exited before listening (${code}): ${output.slice(-1000)}`)));
    child.once("error", finish);
  });
  const routes = [
    ["GET", "/api/overview"],
    ["GET", "/api/tenants"],
    ["GET", "/api/packages"],
    ["POST", "/api/tenants"],
    ["POST", "/api/releases/block"],
    ["POST", "/api/studio/inspect"],
    ["POST", "/api/reviews/example/decide"],
  ];
  for (const [method, path] of routes) {
    for (const authorization of [undefined, "Bearer wrong-token"]) {
      const response = await fetch(`${origin}${path}`, { method, headers: authorization ? { authorization } : {}, ...(method === "POST" ? { body: "{}" } : {}) });
      assert.equal(response.status, 401, `${method} ${path} must reject ${authorization ? "wrong" : "missing"} token`);
    }
  }
  const overview = await fetch(`${origin}/api/overview`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(overview.status, 200);
  assert.ok((await overview.json()).publicKey);
  console.log("operator API self-test passed (privileged routes reject missing/wrong token; valid token reaches overview)");
} finally {
  if (child.exitCode === null) {
    const stopped = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await stopped;
  }
  await rm(state, { recursive: true, force: true });
}
