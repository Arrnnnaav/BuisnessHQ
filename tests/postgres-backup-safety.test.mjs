import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

test("unfinished PostgreSQL backup and restore commands refuse to run", () => {
  for (const args of [["backup"], ["backup", "--tenant=example"], ["backup:full"], ["restore", "nonexistent.sql.gz", "--clean=true"]]) {
    const result = spawnSync(process.execPath, ["core/storage/backup.mjs", ...args], {
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: "postgres://invalid:invalid@127.0.0.1:1/invalid" },
      timeout: 5000,
    });
    assert.equal(result.status, 1, `${args[0]} must fail without accessing a database`);
    assert.match(result.stderr, /PostgreSQL backup and restore commands are disabled/);
  }
});
