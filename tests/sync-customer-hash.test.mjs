import assert from "node:assert/strict";
import { test } from "node:test";
import { customerSnapshotHash } from "../core/sync/customer-snapshot-hash.mjs";
import { taskSnapshotHash } from "../core/sync/snapshot-hash.mjs";

test("customer baseline fingerprint is stable and distinct from task baselines", () => {
  const contact = { id: "a", tenantId: "owner", kind: "contacts", email: "owner@example.test" };
  const lead = { id: "b", tenantId: "owner", kind: "leads", contactId: "a" };
  const hash = customerSnapshotHash("owner", [contact, lead]);
  assert.equal(hash, customerSnapshotHash("owner", [{ contactId: "a", kind: "leads", tenantId: "owner", id: "b" }, { email: contact.email, kind: "contacts", tenantId: "owner", id: "a" }]));
  assert.notEqual(hash, taskSnapshotHash("owner", [contact, lead]));
  assert.notEqual(hash, customerSnapshotHash("owner", [{ ...contact, email: "changed@example.test" }, lead]));
  assert.throws(() => customerSnapshotHash("owner", [lead]), /invalid relationships/);
  assert.throws(() => customerSnapshotHash("owner", [contact, { ...contact }]), /duplicate|Invalid/);
  assert.throws(() => customerSnapshotHash("other", [contact]), /cross-workspace/);
  assert.throws(() => customerSnapshotHash("owner", [{ ...contact, unsupported: undefined }]), /JSON values/);
});
