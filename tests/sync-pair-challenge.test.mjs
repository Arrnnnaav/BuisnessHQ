import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CredentialVault } from "../core/security/credential-vault.mjs";
import { TaskStore } from "../core/tasks/task-store.mjs";
import { storeTaskPair } from "../core/sync/pair-key-store.mjs";
import { openPairInvitation, sealPairInvitation } from "../core/sync/pair-invitation.mjs";

test("recipient challenge is persisted, baseline-bound and consumed with pairing", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-pair-challenge-"));
  try {
    const path = join(root, "tasks.json"), tasks = new TaskStore({ stateFile: path }); await tasks.load();
    await tasks.create("owner", { title: "Original" });
    const request = await tasks.issueSyncChallenge("owner", "sender-a");
    const restarted = new TaskStore({ stateFile: path }); await restarted.load();
    const password = "synthetic pairing passphrase", key = randomBytes(32);
    const expected = { workspace: "owner", sender: "sender-a", recipient: request.deviceId, baseHash: request.baseHash, challenge: request.token, expiresAt: request.expiresAt };
    const invitation = await sealPairInvitation({ password, ...expected, key });
    const received = await openPairInvitation({ password, invitation, expected });
    const vault = new CredentialVault({ stateFile: join(root, "vault.json"), keyFile: join(root, ".vault-key") }); await vault.load();
    const args = { vault, tasks: restarted, tenantId: "owner", deviceId: request.deviceId, peerId: "sender-a", base: restarted.list("owner"), key: received, challengeToken: request.token };
    await assert.rejects(storeTaskPair({ ...args, challengeToken: "0".repeat(64) }), /challenge/);
    await storeTaskPair(args);
    const saved = JSON.parse(await readFile(path, "utf8"));
    assert.deepEqual(saved.syncChallenges, []);
    assert.equal(saved.syncPairs.length, 1);
    await assert.rejects(storeTaskPair(args), /already exists/);
    received.fill(0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a changed local baseline prevents consuming a pairing challenge", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-pair-stale-"));
  try {
    const tasks = new TaskStore({ stateFile: join(root, "tasks.json") }); await tasks.load();
    const request = await tasks.issueSyncChallenge("owner", "sender-a");
    await tasks.create("owner", { title: "Changed after challenge" });
    await assert.rejects(tasks.initializeSyncPair("owner", { deviceId: request.deviceId, peerId: "sender-a", base: tasks.list("owner"), key: randomBytes(32), challengeToken: request.token }), /challenge/);
    const saved = JSON.parse(await readFile(tasks.stateFile, "utf8"));
    assert.equal(saved.syncChallenges.length, 1);
    assert.equal(saved.syncPairs.length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("canceling a request prevents its later use and cannot cancel a newer request", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-pair-cancel-"));
  try {
    const path = join(root, "tasks.json"), tasks = new TaskStore({ stateFile: path }); await tasks.load();
    const old = await tasks.issueSyncChallenge("owner", "sender-a");
    const current = await tasks.issueSyncChallenge("owner", "sender-a");
    await assert.rejects(tasks.cancelSyncChallenge("owner", old.token), /changed/);
    await tasks.cancelSyncChallenge("owner", current.token);
    const reopened = new TaskStore({ stateFile: path }); await reopened.load();
    assert.equal(reopened.pendingSyncChallenge("owner"), null);
    await assert.rejects(reopened.initializeSyncPair("owner", { deviceId: current.deviceId, peerId: "sender-a", base: [], key: randomBytes(32), challengeToken: current.token }), /challenge/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("task sync status remains owner-scoped with multiple pairs and an expired request", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-pair-status-"));
  try {
    const path = join(root, "tasks.json"), tasks = new TaskStore({ stateFile: path }); await tasks.load();
    const key = randomBytes(32);
    await tasks.initializeSyncPair("owner", { deviceId: "local", peerId: "z-peer", base: [], key });
    await tasks.initializeSyncPair("owner", { deviceId: "local", peerId: "a-peer", base: [], key });
    await tasks.initializeSyncPair("other", { deviceId: "other-local", peerId: "other-peer", base: [], key });
    const request = await tasks.issueSyncChallenge("owner", "new-peer");
    const originalNow = Date.now;
    try {
      Date.now = () => request.expiresAt + 1;
      const reopened = new TaskStore({ stateFile: path }); await reopened.load();
      const status = reopened.taskSyncStatus("owner");
      assert.deepEqual(status.pairs.map((pair) => pair.peerId), ["a-peer", "z-peer"]);
      assert.equal(status.request.state, "expired");
      assert.equal(status.request.peerId, "new-peer");
      assert.doesNotMatch(JSON.stringify(status), new RegExp(key.toString("hex")));
      assert.deepEqual(reopened.taskSyncStatus("other").pairs.map((pair) => pair.peerId), ["other-peer"]);
    } finally { Date.now = originalNow; }
  } finally { await rm(root, { recursive: true, force: true }); }
});
