import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("unsupported task sync data is rejected before database writes and credentials are not logged", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-migration-check-"));
  try {
    await writeFile(join(root, "tasks.json"), JSON.stringify({ version: 2, tasks: [], syncPairs: [] }));
    await writeFile(join(root, "auth.json"), JSON.stringify({ users: [{ id: "owner", email: "owner@example.test" }] }));
    const result = spawnSync(process.execPath, ["scripts/migrate-to-postgres.mjs"], { cwd: process.cwd(), env: { ...process.env, BUSINESSOS_DATA_ROOT: root, DATABASE_URL: "postgres://test:synthetic-secret@127.0.0.1:1/test" }, encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Task sync state cannot be migrated/);
    assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /synthetic-secret|Migrating users/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
