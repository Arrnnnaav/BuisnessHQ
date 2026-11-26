import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TaskStore } from "../core/tasks/task-store.mjs";
import { taskSnapshotHash } from "../core/sync/snapshot-hash.mjs";
import { openSnapshot, sealSnapshot } from "../core/sync/snapshot-envelope.mjs";

test("two isolated task stores merge independent work and reject stale or conflicting changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-sync-tasks-"));
  try {
    const firstFile = join(root, "first.json"), secondFile = join(root, "second.json");
    const first = new TaskStore({ stateFile: firstFile }); await first.load();
    const shared = await first.create("owner", { title: "Shared task" });
    await first.create("other", { title: "Other workspace" });
    const base = first.list("owner");
    await copyFile(firstFile, secondFile);
    const second = new TaskStore({ stateFile: secondFile }); await second.load();
    await first.setStatus("owner", shared.id, "done");
    await second.create("owner", { title: "Remote task" });
    const left = first.list("owner"), right = second.list("owner");
    const key = randomBytes(32), baseHash = taskSnapshotHash("owner", base);
    const packet = sealSnapshot(key, { version: 1, workspace: "owner", sender: "device-b", recipient: "device-a", baseHash, epoch: 0, sequence: 1 }, right);
    const received = openSnapshot(key, packet, { workspace: "owner", sender: "device-b", recipient: "device-a", baseHash, epoch: 0, lastSequence: 0 });
    await first.applySyncSnapshot("owner", { base, expectedLocal: left, remote: received.records });
    await second.applySyncSnapshot("owner", { base, expectedLocal: right, remote: left });
    assert.deepEqual(first.list("owner"), second.list("owner"));
    assert.equal(first.list("other")[0].title, "Other workspace");
    const reopened = new TaskStore({ stateFile: firstFile }); await reopened.load();
    assert.deepEqual(reopened.list("owner"), first.list("owner"));
    const common = first.list("owner");
    await first.setStatus("owner", shared.id, "dismissed");
    await second.setStatus("owner", shared.id, "open");
    const before = await readFile(firstFile, "utf8");
    await assert.rejects(first.applySyncSnapshot("owner", { base: common, expectedLocal: common, remote: second.list("owner") }), (error) => error.code === "SYNC_STALE");
    await assert.rejects(first.applySyncSnapshot("owner", { base: common, expectedLocal: first.list("owner"), remote: second.list("owner") }), (error) => error.code === "SYNC_CONFLICT");
    assert.equal(await readFile(firstFile, "utf8"), before);
    const crossWorkspace = { ...second.list("owner")[0], id: first.list("other")[0].id };
    await assert.rejects(first.applySyncSnapshot("owner", { base: common, expectedLocal: first.list("owner"), remote: [...common, crossWorkspace] }), /another workspace/);
    assert.equal(await readFile(firstFile, "utf8"), before);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("authenticated receive commits replay state and merged tasks together", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-sync-transaction-"));
  try {
    const path = join(root, "tasks.json"), store = new TaskStore({ stateFile: path }); await store.load();
    await store.create("owner", { title: "Original" });
    const base = store.list("owner"), key = randomBytes(32);
    const { baseHash } = await store.initializeSyncPair("owner", { deviceId: "a", peerId: "b", base, key });
    await assert.rejects(store.createSyncSnapshot("owner", "b", key), /verify/i);
    await assert.rejects(store.confirmSyncVerification("owner", "b", key, "0000-0000-0000"), /does not match/i);
    await store.confirmSyncVerification("owner", "b", key, store.syncVerificationCode("owner", "b", key));
    const remote = [...base, { ...base[0], id: "remote-task", title: "Remote" }];
    const packet = sealSnapshot(key, { version: 1, workspace: "owner", sender: "b", recipient: "a", baseHash, epoch: 0, sequence: 1 }, remote);
    const before = await readFile(path, "utf8");
    const invalid = sealSnapshot(key, { version: 1, workspace: "owner", sender: "b", recipient: "a", baseHash, epoch: 0, sequence: 1 }, [...base, { ...remote[1], detail: { unexpected: true } }]);
    assert.throws(() => store.reviewSyncSnapshot("owner", "b", key, invalid, { mode: "first" }), /Invalid synced task/);
    const nullRecord = sealSnapshot(key, { version: 1, workspace: "owner", sender: "b", recipient: "a", baseHash, epoch: 0, sequence: 1 }, [null]);
    assert.throws(() => store.reviewSyncSnapshot("owner", "b", key, nullRecord, { mode: "first" }), /Invalid synced task/);
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, invalid, base), /Invalid synced task/);
    assert.equal(await readFile(path, "utf8"), before);
    assert.doesNotMatch(before, new RegExp(key.toString("hex")));
    assert.doesNotMatch(before, new RegExp(key.toString("base64").replace(/[+]/g, "\\+")));
    const impostorKey = randomBytes(32);
    const impostorPacket = sealSnapshot(impostorKey, { version: 1, workspace: "owner", sender: "b", recipient: "a", baseHash, epoch: 0, sequence: 1 }, remote);
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", impostorKey, impostorPacket, base), /pairing key does not match/);
    assert.equal(await readFile(path, "utf8"), before);
    const blocked = join(root, "not-a-directory"); await writeFile(blocked, "keep");
    store.stateFile = join(blocked, "tasks.json");
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, packet, base));
    assert.deepEqual(store.list("owner"), base);
    assert.equal(await readFile(path, "utf8"), before);
    store.stateFile = path;
    await store.acceptSyncSnapshot("owner", "b", key, packet, base);
    const reopened = new TaskStore({ stateFile: path }); await reopened.load();
    assert.equal(reopened.list("owner").length, 2);
    await reopened.setStatus("owner", base[0].id, "done");
    const afterLocalEdit = reopened.list("owner");
    assert.deepEqual(await reopened.acceptSyncSnapshot("owner", "b", key, packet, afterLocalEdit), { count: 2, sequence: 1, alreadyApplied: true });
    assert.deepEqual(reopened.list("owner"), afterLocalEdit, "retry must not overwrite newer local work");
    await assert.rejects(reopened.acceptSyncSnapshot("owner", "b", key, { ...packet, tag: "A".repeat(packet.tag.length) }, afterLocalEdit), /sequence/);
    const corrupted = JSON.parse(await readFile(path, "utf8"));
    corrupted.syncPairs[0].lastAppliedSnapshot.count = -1;
    const corruptPath = join(root, "corrupt-receipt.json");
    await writeFile(corruptPath, JSON.stringify(corrupted));
    await assert.rejects(new TaskStore({ stateFile: corruptPath }).load(), /Invalid task sync state/);
    assert.equal((JSON.parse(await readFile(path, "utf8"))).syncPairs[0].lastSequence, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("refuses duplicate saved task IDs instead of silently discarding data", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-sync-corrupt-"));
  try {
    const path = join(root, "tasks.json");
    const corrupt = JSON.stringify([{ id: "same", tenantId: "owner" }, { id: "same", tenantId: "other" }]);
    await writeFile(path, corrupt);
    await assert.rejects(new TaskStore({ stateFile: path }).load(), /duplicate task/);
    assert.equal(await readFile(path, "utf8"), corrupt);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reviewed conflict choices are bound to the packet and unchanged local snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-sync-choice-"));
  try {
    const path = join(root, "tasks.json"), store = new TaskStore({ stateFile: path }); await store.load();
    const task = await store.create("owner", { title: "Conflicted" }), base = store.list("owner"), key = randomBytes(32);
    const { baseHash } = await store.initializeSyncPair("owner", { deviceId: "a", peerId: "b", base, key });
    await store.confirmSyncVerification("owner", "b", key, store.syncVerificationCode("owner", "b", key));
    await store.setStatus("owner", task.id, "done");
    const local = store.list("owner"), remote = [{ ...base[0], status: "dismissed" }];
    const packet = sealSnapshot(key, { version: 1, workspace: "owner", sender: "b", recipient: "a", baseHash, epoch: 0, sequence: 1 }, remote);
    const preview = store.reviewSyncSnapshot("owner", "b", key, packet, { mode: "first" });
    assert.equal(preview.conflicts[0].id, task.id);
    assert.equal(preview.changes, null);
    assert.throws(() => store.reviewSyncSnapshot("owner", "b", key, packet, { mode: "first", choices: [] }), /every sync conflict/);
    const selected = store.reviewSyncSnapshot("owner", "b", key, packet, { mode: "first", choices: [{ id: task.id, side: "remote" }] });
    assert.equal(selected.changes[0].remote.status, "dismissed");
    assert.match(selected.reviewToken, /^[a-f0-9]{64}$/);
    assert.deepEqual(store.list("owner"), local);
    let review;
    try { await store.acceptSyncSnapshot("owner", "b", key, packet, local); }
    catch (error) { review = error; }
    assert.equal(review.code, "SYNC_CONFLICT");
    assert.equal(review.conflicts[0].id, task.id);
    const choice = { packetHash: review.packetHash, choices: [{ id: task.id, side: "remote" }] };
    const before = await readFile(path, "utf8");
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, packet, local, { ...choice, packetHash: "0".repeat(64) }), /packet changed/);
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, packet, base, choice), (error) => error.code === "SYNC_STALE");
    assert.equal(await readFile(path, "utf8"), before);
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, packet, selected.expectedLocal, { ...selected.resolution, choices: [{ id: task.id, side: "local" }] }, { requireReview: true, reviewToken: selected.reviewToken }), (error) => error.code === "SYNC_STALE");
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, packet, undefined, { ...selected.resolution, choices: [{ id: task.id, side: "local" }] }, { requireReview: true, reviewToken: selected.reviewToken }), (error) => error.code === "SYNC_STALE");
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, packet, selected.expectedLocal, selected.resolution, { requireReview: true }), /review/i);
    await store.acceptSyncSnapshot("owner", "b", key, packet, undefined, selected.resolution, { requireReview: true, reviewToken: selected.reviewToken });
    assert.equal(store.list("owner")[0].status, "dismissed");
    assert.equal((await store.acceptSyncSnapshot("owner", "b", key, packet, store.list("owner"), choice)).alreadyApplied, true);
    const reopened = new TaskStore({ stateFile: path }); await reopened.load();
    assert.equal((await reopened.acceptSyncSnapshot("owner", "b", key, packet, undefined, selected.resolution, { requireReview: true, reviewToken: selected.reviewToken })).alreadyApplied, true);
    await assert.rejects(reopened.acceptSyncSnapshot("owner", "b", key, packet, selected.expectedLocal, selected.resolution, { requireReview: true, reviewToken: "0".repeat(64) }), (error) => error.code === "SYNC_STALE");
    await assert.rejects(store.acceptSyncSnapshot("owner", "b", key, packet, store.list("owner"), { ...choice, choices: [{ id: task.id, side: "local" }] }), /sequence/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
