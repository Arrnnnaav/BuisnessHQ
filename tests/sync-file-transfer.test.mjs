import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCheckpointProof } from "../core/sync/checkpoint-proof.mjs";
import { decodeSyncTransfer, encodeSyncTransfer, readSyncTransfer, writeSyncTransfer } from "../core/sync/file-transfer.mjs";
import { openSnapshot, sealSnapshot } from "../core/sync/snapshot-envelope.mjs";
import { openCustomerSnapshot, sealCustomerSnapshot } from "../core/sync/customer-snapshot-envelope.mjs";

test("bounded transfer bytes round trip without a server-side file path", () => {
  const key = randomBytes(32), meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: "a".repeat(64), epoch: 0, sequence: 1 };
  const message = sealSnapshot(key, meta, [{ id: "t", tenantId: "owner", title: "Private task" }]);
  const bytes = encodeSyncTransfer({ type: "snapshot", message });
  assert.ok(Buffer.isBuffer(bytes));
  assert.doesNotMatch(bytes.toString("utf8"), /Private task/);
  assert.deepEqual(decodeSyncTransfer(bytes), { type: "snapshot", message });
  assert.throws(() => decodeSyncTransfer(Buffer.alloc(1_400_001)), /oversized/i);
  assert.throws(() => decodeSyncTransfer(Buffer.from([0xff])), /Invalid sync transfer/);
  assert.throws(() => decodeSyncTransfer("not bytes"), /Invalid sync transfer/);
  assert.throws(() => encodeSyncTransfer({ type: "snapshot", message: { ...message, extra: "unexpected" } }), /Invalid sync transfer/);
});

test("transfers encrypted snapshots and checkpoint proofs without overwriting files", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-sync-files-"));
  try {
    const key = randomBytes(32), meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: "a".repeat(64), epoch: 0, sequence: 1 };
    const packet = sealSnapshot(key, meta, [{ id: "task", tenantId: "owner", title: "Private client" }]);
    const path = join(root, "packet.bossync");
    await writeSyncTransfer(path, { type: "snapshot", message: packet });
    assert.doesNotMatch(await readFile(path, "utf8"), /Private client/);
    await assert.rejects(writeSyncTransfer(path, { type: "snapshot", message: packet }), { code: "EEXIST" });
    const received = await readSyncTransfer(path);
    assert.equal(received.type, "snapshot");
    assert.equal(openSnapshot(key, received.message, { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0 }).records[0].title, "Private client");
    const proof = createCheckpointProof(key, { ...meta, nextHash: "b".repeat(64) });
    const proofPath = join(root, "proof.bossync");
    await writeSyncTransfer(proofPath, { type: "checkpoint", message: proof });
    assert.deepEqual((await readSyncTransfer(proofPath)).message, proof);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("transfers an encrypted customer snapshot with a distinct packet type", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-sync-files-"));
  try {
    const key = randomBytes(32), meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: "b".repeat(64), epoch: 0, sequence: 1 };
    const records = [{ id: "customer", tenantId: "owner", kind: "contacts", email: "private@example.test" }];
    const packet = sealCustomerSnapshot(key, meta, records);
    const path = join(root, "customer.bossync");
    await writeSyncTransfer(path, { type: "customer-snapshot", message: packet });
    assert.doesNotMatch(await readFile(path, "utf8"), /private@example/);
    const received = await readSyncTransfer(path);
    assert.equal(received.type, "customer-snapshot");
    assert.deepEqual(openCustomerSnapshot(key, received.message, { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0 }).records, records);
    await assert.rejects(writeSyncTransfer(join(root, "wrong-type"), { type: "snapshot", message: packet }), /Invalid sync transfer/);
    await assert.rejects(writeSyncTransfer(join(root, "wrong-scope"), { type: "customer-snapshot", message: { ...packet, scope: "wrong" } }), /Invalid sync transfer/);
    assert.throws(() => openCustomerSnapshot(key, { ...received.message, tag: Buffer.alloc(16).toString("base64") }, { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0 }), /authentication/);
    const project = { id: "project", tenantId: "owner", kind: "projects", title: "Private project", contactId: "customer" };
    const expanded = sealCustomerSnapshot(key, meta, [...records, project], { includeProjects: true });
    const expandedPath = join(root, "expanded.bossync");
    await writeSyncTransfer(expandedPath, { type: "customer-snapshot", message: expanded });
    assert.doesNotMatch(await readFile(expandedPath, "utf8"), /Private project/);
    const transferred = await readSyncTransfer(expandedPath);
    assert.equal(openCustomerSnapshot(key, transferred.message, { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0, includeProjects: true }).records.length, 2);
    assert.throws(() => openCustomerSnapshot(key, transferred.message, { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0 }), /packet/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects incomplete, oversized, and unexpected transfer data", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-sync-files-invalid-"));
  try {
    const path = join(root, "bad.bossync");
    await writeFile(path, "{incomplete");
    await assert.rejects(readSyncTransfer(path), /Invalid sync transfer/);
    await writeFile(path, "x".repeat(1_400_001));
    await assert.rejects(readSyncTransfer(path), /oversized/);
    await assert.rejects(writeSyncTransfer(join(root, "invalid.bossync"), { type: "snapshot", message: { secret: "must not be exported" } }), /Invalid sync transfer/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
