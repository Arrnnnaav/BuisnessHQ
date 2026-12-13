import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backupRuntime, restoreRuntime } from "../core/storage/runtime-backup.mjs";

test("backup rejects a destination inside a two-dot-prefixed workspace folder", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-backup-boundary-"));
  try {
    const dataRoot = join(root, "data");
    await mkdir(join(dataRoot, "..receipts"), { recursive: true });
    const output = join(dataRoot, "..receipts", "backup.bos");
    await assert.rejects(backupRuntime({ dataRoot, output, password: "synthetic-password-2026" }), /outside the data directory/);
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("backup restores a legitimate two-dot-prefixed file and folder", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-restore-boundary-"));
  try {
    const dataRoot = join(root, "data"), restored = join(root, "restored"), output = join(root, "backup.bos");
    await mkdir(join(dataRoot, "..receipts"), { recursive: true });
    await writeFile(join(dataRoot, "..notes"), "owner notes");
    await writeFile(join(dataRoot, "..receipts", "sale.txt"), "receipt");
    await backupRuntime({ dataRoot, output, password: "synthetic-password-2026" });
    await restoreRuntime({ input: output, dataRoot: restored, password: "synthetic-password-2026" });
    assert.equal(await readFile(join(restored, "..notes"), "utf8"), "owner notes");
    assert.equal(await readFile(join(restored, "..receipts", "sale.txt"), "utf8"), "receipt");
  } finally { await rm(root, { recursive: true, force: true }); }
});
