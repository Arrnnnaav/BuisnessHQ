import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { guardInterruptedRestore, prepareDesktopRestore, restoreAndRestart } from "./restore-flow.mjs";
import { backupRuntime } from "../../core/storage/runtime-backup.mjs";
import { AuthService } from "../../core/auth/auth-service.mjs";

const fixture = async (run) => {
  const parent = await mkdtemp(join(tmpdir(), "businessos-desktop-restore-"));
  const dataRoot = join(parent, "data");
  await mkdir(dataRoot);
  await writeFile(join(dataRoot, "owner.txt"), "current work");
  try { await run({ parent, dataRoot }); }
  finally { if (resolve(parent).startsWith(resolve(tmpdir(), "businessos-desktop-restore-"))) await rm(parent, { recursive: true, force: true }); }
};

const prepare = async (staged) => { await mkdir(staged); await writeFile(join(staged, "owner.txt"), "restored work"); return { sessionsRevoked: true }; };

test("startup detects a restore interrupted after moving the previous workspace", async () => fixture(async ({ parent, dataRoot }) => {
  const previous = join(parent, ".data-before-restore-interrupted");
  const { rename } = await import("node:fs/promises");
  await rename(dataRoot, previous);
  await assert.rejects(guardInterruptedRestore(dataRoot), (error) => error.diagnosticCode === "RESTORE_INTERRUPTED");
  assert.equal(await readFile(join(previous, "owner.txt"), "utf8"), "current work");
  await mkdir(dataRoot);
  await guardInterruptedRestore(dataRoot);
}));

test("startup permits a new workspace without restore candidates", async () => fixture(async ({ parent }) => {
  await guardInterruptedRestore(join(parent, "new-data"));
}));

test("desktop restore keeps prior data and starts the restored workspace", async () => fixture(async ({ dataRoot }) => {
  const order = [];
  const result = await restoreAndRestart({ dataRoot, prepare, stop: async () => order.push("stop"), restart: async () => order.push("restart") });
  assert.deepEqual(order, ["stop", "restart"]);
  assert.equal(await readFile(join(dataRoot, "owner.txt"), "utf8"), "restored work");
  assert.equal(await readFile(join(result.previousDataRoot, "owner.txt"), "utf8"), "current work");
  assert.equal(result.sessionsRevoked, true);
}));

test("desktop restores a real encrypted archive and revokes saved sessions", async () => fixture(async ({ parent, dataRoot }) => {
  const password = "synthetic-backup-password-123";
  const archive = join(parent, "owner.bos");
  const auth = new AuthService({ stateFile: join(dataRoot, "auth.json") }); await auth.load();
  const account = await auth.register({ name: "Owner", email: "owner@example.test", password: "synthetic-owner-password" });
  await backupRuntime({ dataRoot, output: archive, password });
  await writeFile(join(dataRoot, "owner.txt"), "newer current work");
  const result = await restoreAndRestart({ dataRoot, prepare: (staged) => prepareDesktopRestore({ input: archive, dataRoot: staged, password }), stop: async () => {}, restart: async () => {} });
  assert.equal(await readFile(join(dataRoot, "owner.txt"), "utf8"), "current work");
  assert.equal(await readFile(join(result.previousDataRoot, "owner.txt"), "utf8"), "newer current work");
  assert.deepEqual(JSON.parse(await readFile(join(dataRoot, "auth.json"), "utf8")).sessions, []);
  const restored = new AuthService({ stateFile: join(dataRoot, "auth.json") }); await restored.load();
  assert.equal((await restored.login({ email: "owner@example.test", password: "synthetic-owner-password" })).user.id, account.user.id);
  assert.equal(result.sessionsRevoked, true);
}));

test("an encrypted archive without a usable owner leaves the current workspace running", async () => fixture(async ({ parent, dataRoot }) => {
  const password = "synthetic-backup-password-123";
  const source = join(parent, "incomplete"); await mkdir(source);
  await writeFile(join(source, "tasks.json"), "[]");
  for (const [index, state] of [null, { users: [], sessions: [] }, { users: [{ id: "owner", email: "owner@example.test", salt: "bad", passwordHash: "bad" }], sessions: [] }].entries()) {
    if (state) await writeFile(join(source, "auth.json"), JSON.stringify(state));
    const archive = join(parent, `no-owner-${index}.bos`);
    await backupRuntime({ dataRoot: source, output: archive, password });
    let stopped = false;
    await assert.rejects(restoreAndRestart({ dataRoot, prepare: (staged) => prepareDesktopRestore({ input: archive, dataRoot: staged, password }), stop: async () => { stopped = true; }, restart: async () => {} }), /usable owner account/i);
    assert.equal(stopped, false);
    assert.equal(await readFile(join(dataRoot, "owner.txt"), "utf8"), "current work");
    assert.equal((await readdir(parent)).some((name) => name.startsWith(".data-incoming-")), false);
  }
}));

test("invalid archive leaves the running workspace untouched", async () => fixture(async ({ parent, dataRoot }) => {
  let stopped = false;
  await assert.rejects(restoreAndRestart({ dataRoot, prepare: async (staged) => { await mkdir(staged); throw new Error("Invalid backup"); }, stop: async () => { stopped = true; }, restart: async () => {} }), /Invalid backup/);
  assert.equal(stopped, false);
  assert.equal(await readFile(join(dataRoot, "owner.txt"), "utf8"), "current work");
  assert.deepEqual((await readdir(parent)).sort(), ["data"]);
}));

test("failed startup rolls back to the previous workspace", async () => fixture(async ({ parent, dataRoot }) => {
  let starts = 0;
  await assert.rejects(restoreAndRestart({ dataRoot, prepare, stop: async () => {}, restart: async () => { if (++starts === 1) throw new Error("restored server failed"); } }), /restored server failed/);
  assert.equal(starts, 2);
  assert.equal(await readFile(join(dataRoot, "owner.txt"), "utf8"), "current work");
  assert.deepEqual((await readdir(parent)).sort(), ["data"]);
}));

test("failed stop never moves current data", async () => fixture(async ({ parent, dataRoot }) => {
  await assert.rejects(restoreAndRestart({ dataRoot, prepare, stop: async () => { throw new Error("server still running"); }, restart: async () => {} }), /server still running/);
  assert.equal(await readFile(join(dataRoot, "owner.txt"), "utf8"), "current work");
  assert.deepEqual((await readdir(parent)).sort(), ["data"]);
}));
