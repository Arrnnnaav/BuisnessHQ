import assert from "node:assert/strict";
import { test } from "node:test";
import { backupAndRestart } from "./backup-flow.mjs";

test("desktop backup stops writes and restarts after success", async () => {
  const order = [];
  const result = await backupAndRestart({ stop: async () => order.push("stop"), backup: async () => { order.push("backup"); return { files: 3 }; }, restart: async () => order.push("restart") });
  assert.deepEqual(order, ["stop", "backup", "restart"]);
  assert.deepEqual(result, { files: 3 });
});

test("desktop backup restarts after archive failure", async () => {
  const order = [];
  await assert.rejects(backupAndRestart({ stop: async () => order.push("stop"), backup: async () => { order.push("backup"); throw new Error("archive failed"); }, restart: async () => order.push("restart") }), /archive failed/);
  assert.deepEqual(order, ["stop", "backup", "restart"]);
});

test("desktop backup does not archive if server cannot stop", async () => {
  let called = false;
  await assert.rejects(backupAndRestart({ stop: async () => { throw new Error("stop failed"); }, backup: async () => { called = true; }, restart: async () => {} }), /stop failed/);
  assert.equal(called, false);
});

test("reports a saved backup separately when reopening fails", async () => {
  const restartFailure = new Error("server unavailable");
  await assert.rejects(backupAndRestart({ stop: async () => {}, backup: async () => ({ files: 3 }), restart: async () => { throw restartFailure; } }), (error) => {
    assert.equal(error.code, "BACKUP_SAVED_RESTART_FAILED");
    assert.match(error.message, /backup was saved/i);
    assert.equal(error.cause, restartFailure);
    return true;
  });
});

test("preserves both failures when backup and reopening fail", async () => {
  const backupFailure = new Error("disk full");
  const restartFailure = new Error("server unavailable");
  await assert.rejects(backupAndRestart({ stop: async () => {}, backup: async () => { throw backupFailure; }, restart: async () => { throw restartFailure; } }), (error) => {
    assert.equal(error.code, "BACKUP_AND_RESTART_FAILED");
    assert.deepEqual(error.errors, [backupFailure, restartFailure]);
    return true;
  });
});
