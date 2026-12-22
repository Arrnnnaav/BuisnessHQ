import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { dashboardBuildCheck, runPreflight } from "../scripts/release-preflight.mjs";
import { createStorageFactory } from "../core/storage/index.mjs";

assert.throws(() => createStorageFactory({ mode: "postgres" }), /migration is incomplete/);
assert.throws(() => createStorageFactory({ mode: "unknown" }), /Unsupported runtime storage/);
const unsupportedStorage = await runPreflight({ root: resolve("."), env: { BUSINESSOS_STORAGE: "postgres" } });
assert.equal(unsupportedStorage.verdict, "BLOCKED");
assert.ok(unsupportedStorage.errors.some((error) => error.startsWith("runtime-storage:")));

const staging = await runPreflight({ root: resolve("."), target: "staging", env: {} });
assert.equal(staging.verdict, "PASS", staging.errors.join("\n"));
assert.equal(staging.summary.plugins, 10);
assert.equal(staging.summary.packages, 5);
assert.ok(staging.plugins.find((item) => item.id === "catalog")?.readiness.installable);
assert.ok(staging.plugins.find((item) => item.id === "meta-ads-team")?.readiness.installable);
for (const id of ["crm", "projects", "quotations"]) assert.equal(staging.plugins.find((item) => item.id === id)?.readiness.installable, true);

const blocked = await runPreflight({ root: resolve("."), target: "pilot", env: {} });
assert.equal(blocked.verdict, "BLOCKED");
assert.ok(blocked.errors.some((error) => error.startsWith("customer-consent:")));
assert.equal(dashboardBuildCheck(resolve("apps/dashboard")).passed, false);
const buildRoot = mkdtempSync(resolve(tmpdir(), "businessos-release-build-"));
try {
  const dist = resolve(buildRoot, "apps/dashboard/dist");
  mkdirSync(resolve(dist, "assets"), { recursive: true });
  writeFileSync(resolve(dist, "index.html"), '<script type="module" src="/assets/app.js"></script><link href="/assets/app.css" rel="stylesheet">');
  assert.equal(dashboardBuildCheck(buildRoot).passed, false, "A missing JS bundle must block release");
  writeFileSync(resolve(dist, "assets/app.js"), "console.log('ready')");
  assert.equal(dashboardBuildCheck(buildRoot).passed, false, "A missing stylesheet must block release");
  writeFileSync(resolve(dist, "assets/app.css"), "body { color: black; }");
  assert.equal(dashboardBuildCheck(buildRoot).passed, true);
} finally {
  rmSync(buildRoot, { recursive: true, force: true });
}

const approved = await runPreflight({ root: resolve("."), target: "pilot", env: {
  CUSTOMER_PILOT_APPROVED: "1",
  OPERATOR_TOKEN: "a".repeat(32),
  BUSINESSOS_AI_CONFIGURED: "1",
  BUSINESSOS_TLS_TERMINATED: "1",
  BUSINESSOS_BACKUP_CONFIGURED: "1",
  BUSINESSOS_EXTERNAL_WRITES: "0",
} });
assert.equal(approved.verdict, dashboardBuildCheck(resolve(".")).passed ? "PASS" : "BLOCKED", approved.errors.join("\n"));
if (!dashboardBuildCheck(resolve(".")).passed) assert.ok(approved.errors.some((error) => error.startsWith("dashboard-build:")));
console.log("release preflight self-test passed");
