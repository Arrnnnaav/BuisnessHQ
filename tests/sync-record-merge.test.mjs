import assert from "node:assert/strict";
import { test } from "node:test";
import { compareReplicas, mergeRecordSnapshots, resolveRecordConflicts, resolveReplicaDifferences } from "../core/sync/record-merge.mjs";

const row = (id, title) => ({ id, tenantId: "owner", title });
const merge = (base, local, remote) => mergeRecordSnapshots({ tenantId: "owner", base, local, remote });

test("combines independent edits, creations and deletions against the common baseline", () => {
  const base = [row("a", "old"), row("b", "old"), row("c", "old")];
  const result = merge(base, [row("a", "new"), row("b", "old"), row("d", "local")], [row("a", "old"), row("b", "remote"), row("c", "old"), row("e", "remote")]);
  assert.deepEqual(result, { merged: [row("a", "new"), row("b", "remote"), row("d", "local"), row("e", "remote")], conflicts: [] });
  result.merged[0].title = "changed";
  assert.equal(base[0].title, "old");
});

test("does not silently resolve concurrent edits, delete/edit, or independent same-id creates", () => {
  const result = merge([row("a", "base"), row("b", "base")], [row("a", "left"), row("c", "left")], [row("a", "right"), row("b", "right"), row("c", "right")]);
  assert.equal(result.merged, null);
  assert.deepEqual(result.conflicts.map(({ id, kind }) => [id, kind]), [["a", "concurrent-edit"], ["b", "delete-edit"], ["c", "concurrent-create"]]);
});

test("rejects duplicates and records from another workspace", () => {
  assert.throws(() => merge([], [row("a", "one"), row("a", "two")], []), /Invalid/);
  assert.throws(() => merge([], [], [{ ...row("a", "one"), tenantId: "other" }]), /cross-workspace/);
  assert.throws(() => mergeRecordSnapshots({ tenantId: "", base: [], local: [], remote: [] }), /workspace/);
});

test("preserves equal independent edits and treats property order as irrelevant", () => {
  const base = [row("a", "base")];
  const left = [row("a", "new")];
  const right = [{ title: "new", tenantId: "owner", id: "a" }];
  assert.deepEqual(merge(base, left, right), { merged: left, conflicts: [] });
});

test("explicit choices resolve all conflicts including deletion without losing unrelated work", () => {
  const base = [row("a", "base"), row("b", "base"), row("d", "base")];
  const local = [row("a", "local"), row("d", "local change")];
  const remote = [row("a", "remote"), row("b", "remote change"), row("d", "base"), row("e", "new")];
  const input = { tenantId: "owner", base, local, remote };
  assert.throws(() => resolveRecordConflicts({ ...input, choices: [{ id: "a", side: "local" }] }), /every sync conflict/);
  assert.throws(() => resolveRecordConflicts({ ...input, choices: [{ id: "a", side: "local" }, { id: "a", side: "remote" }] }), /Invalid/);
  assert.deepEqual(resolveRecordConflicts({ ...input, choices: [{ id: "a", side: "remote" }, { id: "b", side: "local" }] }), [row("a", "remote"), row("d", "local change"), row("e", "new")]);
});

test("post-round reconciliation requires a choice for every difference", () => {
  const input = { tenantId: "owner", local: [row("a", "local"), row("b", "local")], remote: [row("a", "remote"), row("c", "remote")] };
  assert.deepEqual(compareReplicas(input).map((item) => item.id), ["a", "b", "c"]);
  assert.throws(() => resolveReplicaDifferences({ ...input, choices: [{ id: "a", side: "local" }] }), /every sync difference/);
  assert.deepEqual(resolveReplicaDifferences({ ...input, choices: [{ id: "a", side: "remote" }, { id: "b", side: "local" }, { id: "c", side: "local" }] }), [row("a", "remote"), row("b", "local")]);
});
