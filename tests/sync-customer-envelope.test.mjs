import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { openCustomerSnapshot, sealCustomerSnapshot } from "../core/sync/customer-snapshot-envelope.mjs";
import { openSnapshot, sealSnapshot } from "../core/sync/snapshot-envelope.mjs";
import { customerSnapshotHash } from "../core/sync/customer-snapshot-hash.mjs";

test("customer snapshots are encrypted, bound to the pairing and separated from task packets", () => {
  const key = randomBytes(32);
  const records = [{ id: "c", tenantId: "owner", kind: "contacts", email: "private@example.test" }, { id: "l", tenantId: "owner", kind: "leads", contactId: "c" }];
  const meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", [records[0]]), epoch: 1, sequence: 2 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 1, lastSequence: 1 };
  const packet = sealCustomerSnapshot(key, meta, records);
  assert.doesNotMatch(JSON.stringify(packet), /private@example/);
  assert.deepEqual(openCustomerSnapshot(key, packet, expected).records, records);
  assert.throws(() => openCustomerSnapshot(randomBytes(32), packet, expected), /authentication/);
  assert.throws(() => openCustomerSnapshot(key, packet, { ...expected, lastSequence: 2 }), /sequence/);
  assert.throws(() => openCustomerSnapshot(key, { ...packet, recipient: "other" }, expected), /pairing/);
  assert.throws(() => openCustomerSnapshot(key, { ...packet, tag: Buffer.alloc(16).toString("base64") }, expected), /authentication/);
  const { scope, ...raw } = packet;
  assert.throws(() => openSnapshot(key, raw, expected), /authentication/, "customer packet cannot be opened as a task packet");
  assert.throws(() => openCustomerSnapshot(key, { scope, ...sealSnapshot(key, meta, records) }, expected), /authentication/, "task packet cannot be opened as a customer packet");
  assert.throws(() => sealCustomerSnapshot(key, meta, [{ id: "l", tenantId: "owner", kind: "leads", contactId: "missing" }]), /invalid relationships/);
  assert.throws(() => sealCustomerSnapshot(key, meta, [{ id: "m", tenantId: "owner", kind: "messages" }]), /Unsupported/);
  assert.throws(() => openCustomerSnapshot(key, { ...packet, extra: true }, expected), /Invalid customer/);
});
