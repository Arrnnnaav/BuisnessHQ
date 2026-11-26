import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtemp, readFile, rm, writeFile, access } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backupAndRestart } from "../apps/desktop/backup-flow.mjs";
import { restoreAndRestart } from "../apps/desktop/restore-flow.mjs";

test("disk-full backup removes the partial archive and restarts without changing workspace data", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-backup-enospc-"));
  const dataRoot = join(root, "data"); const target = join(root, "backup.bos");
  await fs.promises.mkdir(dataRoot);
  await writeFile(join(dataRoot, "auth.json"), "synthetic owner data");
  const originalOpen = fs.promises.open;
  fs.promises.open = async (path, ...args) => {
    const handle = await originalOpen(path, ...args);
    if (String(path) !== target) return handle;
    return {
      writeFile: async (data) => { await handle.writeFile(data.subarray(0, 20)); throw Object.assign(new Error("synthetic disk full"), { code: "ENOSPC" }); },
      sync: () => handle.sync(), close: () => handle.close(),
    };
  };
  syncBuiltinESMExports();
  try {
    const { backupRuntime } = await import("../core/storage/runtime-backup.mjs");
    const calls = [];
    await assert.rejects(backupAndRestart({ stop: async () => calls.push("stop"), backup: () => backupRuntime({ dataRoot, output: target, password: "synthetic-backup-password" }), restart: async () => calls.push("restart") }), (error) => error.code === "ENOSPC");
    assert.deepEqual(calls, ["stop", "restart"]);
    await assert.rejects(access(target), (error) => error.code === "ENOENT");
    assert.equal(await readFile(join(dataRoot, "auth.json"), "utf8"), "synthetic owner data");
  } finally {
    fs.promises.open = originalOpen; syncBuiltinESMExports();
    await rm(root, { recursive: true, force: true });
  }
});

test("disk-full restore leaves the original workspace running and removes staging", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-restore-enospc-"));
  const dataRoot = join(root, "data"); const archive = join(root, "backup.bos");
  await fs.promises.mkdir(dataRoot);
  await writeFile(join(dataRoot, "auth.json"), JSON.stringify({ users: [], sessions: [] }));
  await writeFile(join(dataRoot, "owner.txt"), "original owner data");
  const { backupRuntime, restoreRuntime } = await import("../core/storage/runtime-backup.mjs");
  await backupRuntime({ dataRoot, output: archive, password: "synthetic-backup-password" });
  const originalWriteFile = fs.promises.writeFile;
  fs.promises.writeFile = async (path, data, options) => {
    if (String(path).includes("-incoming-") && String(path).endsWith("owner.txt")) {
      await originalWriteFile(path, data.subarray(0, 3), options);
      throw Object.assign(new Error("synthetic disk full"), { code: "ENOSPC" });
    }
    return originalWriteFile(path, data, options);
  };
  syncBuiltinESMExports();
  try {
    let stopped = false; let restarted = false;
    await assert.rejects(restoreAndRestart({ dataRoot, prepare: (staged) => restoreRuntime({ input: archive, dataRoot: staged, password: "synthetic-backup-password" }), stop: async () => { stopped = true; }, restart: async () => { restarted = true; } }), (error) => error.code === "ENOSPC");
    assert.equal(stopped, false); assert.equal(restarted, false);
    assert.equal(await readFile(join(dataRoot, "owner.txt"), "utf8"), "original owner data");
    assert.deepEqual((await fs.promises.readdir(root)).sort(), ["backup.bos", "data"]);
  } finally {
    fs.promises.writeFile = originalWriteFile; syncBuiltinESMExports();
    await rm(root, { recursive: true, force: true });
  }
});
