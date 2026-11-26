import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { openSnapshot, sealSnapshot } from "../core/sync/snapshot-envelope.mjs";

const metadata = { version: 1, workspace: "workspace-1", sender: "device-a", recipient: "device-b", baseHash: "a".repeat(64), epoch: 0, sequence: 3 };
const expected = { workspace: metadata.workspace, sender: metadata.sender, recipient: metadata.recipient, baseHash: metadata.baseHash, epoch: 0, lastSequence: 2 };

test("encrypts and authenticates task snapshots and metadata", () => {
  const key = randomBytes(32), records = [{ id: "one", tenantId: "workspace-1", title: "Private customer follow-up" }];
  const sealed = sealSnapshot(key, metadata, records);
  assert.doesNotMatch(JSON.stringify(sealed), /Private customer/);
  assert.deepEqual(openSnapshot(key, sealed, expected), { sequence: 3, records });
  assert.notEqual(sealSnapshot(key, metadata, records).iv, sealed.iv);
  assert.throws(() => openSnapshot(randomBytes(32), sealed, expected), /authentication/);
  assert.throws(() => openSnapshot(key, { ...sealed, sequence: 4 }, expected), /authentication/);
  assert.throws(() => openSnapshot(key, { ...sealed, epoch: 1 }, { ...expected, epoch: 1 }), /authentication/);
  const tampered = Buffer.from(sealed.ciphertext, "base64"); tampered[0] ^= 1;
  assert.throws(() => openSnapshot(key, { ...sealed, ciphertext: tampered.toString("base64") }, expected), /authentication/);
});

test("rejects replay, wrong pairing or baseline and malformed inputs", () => {
  const key = randomBytes(32), sealed = sealSnapshot(key, metadata, []);
  for (const change of [{ lastSequence: 3 }, { sender: "other" }, { recipient: "other" }, { workspace: "other" }, { baseHash: "b".repeat(64) }, { epoch: 1 }]) assert.throws(() => openSnapshot(key, sealed, { ...expected, ...change }), /pairing, baseline, epoch, or sequence/);
  assert.throws(() => openSnapshot(key, { ...sealed, tag: "bad!" }, expected), /Invalid encrypted/);
  assert.throws(() => sealSnapshot(Buffer.alloc(12), metadata, []), /32-byte/);
  assert.throws(() => sealSnapshot(key, metadata, [{ value: "x".repeat(1_000_000) }]), /too large/);
});
