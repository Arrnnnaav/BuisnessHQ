import assert from "node:assert/strict";
import { test } from "node:test";
import { taskSnapshotHash } from "../core/sync/snapshot-hash.mjs";

test("baseline hash is independent of record and field order, but identifies content and workspace", () => {
  const rows = [{ id: "a", tenantId: "owner", title: "A", extra: { z: 1, a: [true, null] } }, { id: "b", tenantId: "owner", title: "B" }];
  const reordered = [{ title: "B", tenantId: "owner", id: "b" }, { extra: { a: [true, null], z: 1 }, title: "A", tenantId: "owner", id: "a" }];
  assert.equal(taskSnapshotHash("owner", rows), taskSnapshotHash("owner", reordered));
  assert.notEqual(taskSnapshotHash("owner", rows), taskSnapshotHash("owner", [{ ...rows[0], title: "changed" }, rows[1]]));
  assert.notEqual(taskSnapshotHash("owner", []), taskSnapshotHash("other", []));
});

test("baseline hashing rejects ambiguous or cross-workspace records", () => {
  const row = { id: "a", tenantId: "owner" };
  assert.throws(() => taskSnapshotHash("owner", [row, row]), /Invalid/);
  assert.throws(() => taskSnapshotHash("other", [row]), /cross-workspace/);
  assert.throws(() => taskSnapshotHash("owner", [{ ...row, value: undefined }]), /JSON values/);
  assert.throws(() => taskSnapshotHash("owner", [{ ...row, value: NaN }]), /JSON values/);
  assert.throws(() => taskSnapshotHash("owner", [{ ...row, value: Array(1) }]), /JSON values/);
});
