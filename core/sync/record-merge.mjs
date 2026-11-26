import { isDeepStrictEqual } from "node:util";

// A baseline must be a previously acknowledged common snapshot, not a backup
// guessed from timestamps. This function does not read, write, or transport data.
export function mergeRecordSnapshots({ tenantId, base, local, remote }) {
  if (typeof tenantId !== "string" || !tenantId) throw new Error("A workspace is required");
  const index = (records) => {
    if (!Array.isArray(records) || records.length > 10000) throw new Error("Invalid sync snapshot");
    const result = new Map();
    for (const record of records) {
      if (!record || typeof record !== "object" || Array.isArray(record) || typeof record.id !== "string" || !record.id || record.tenantId !== tenantId || result.has(record.id)) throw new Error("Invalid or cross-workspace sync record");
      result.set(record.id, record);
    }
    return result;
  };
  const before = index(base), here = index(local), there = index(remote);
  const ids = [...new Set([...before.keys(), ...here.keys(), ...there.keys()])].sort();
  const merged = [], conflicts = [];
  for (const id of ids) {
    const ancestor = before.get(id) ?? null, left = here.get(id) ?? null, right = there.get(id) ?? null;
    let result;
    if (isDeepStrictEqual(left, right)) result = left;
    else if (isDeepStrictEqual(left, ancestor)) result = right;
    else if (isDeepStrictEqual(right, ancestor)) result = left;
    else {
      conflicts.push({ id, kind: !ancestor ? "concurrent-create" : !left || !right ? "delete-edit" : "concurrent-edit", base: ancestor, local: left, remote: right });
      continue;
    }
    if (result) merged.push(result);
  }
  // Never expose a partial result as something callers could apply by mistake.
  return structuredClone({ merged: conflicts.length ? null : merged, conflicts });
}

// A caller must bind the reviewed choices to the same authenticated packet and
// local revision at commit time. This pure helper does not authorize a write.
export function resolveRecordConflicts({ tenantId, base, local, remote, choices }) {
  const preview = mergeRecordSnapshots({ tenantId, base, local, remote });
  if (!Array.isArray(choices) || choices.length !== preview.conflicts.length) throw new Error("Choose a side for every sync conflict");
  const selected = new Map();
  for (const choice of choices) {
    if (!choice || typeof choice.id !== "string" || !["local", "remote"].includes(choice.side) || selected.has(choice.id)) throw new Error("Invalid sync conflict choice");
    selected.set(choice.id, choice.side);
  }
  if (preview.conflicts.some((conflict) => !selected.has(conflict.id))) throw new Error("Choose a side for every sync conflict");
  const adjustedLocal = new Map(local.map((record) => [record.id, record]));
  const adjustedRemote = new Map(remote.map((record) => [record.id, record]));
  for (const conflict of preview.conflicts) {
    const side = selected.get(conflict.id);
    const target = side === "local" ? adjustedRemote : adjustedLocal;
    const chosen = side === "local" ? conflict.local : conflict.remote;
    if (chosen) target.set(conflict.id, chosen); else target.delete(conflict.id);
  }
  return mergeRecordSnapshots({ tenantId, base, local: [...adjustedLocal.values()], remote: [...adjustedRemote.values()] }).merged;
}

// After a round, neither side is assumed to be the unchanged baseline. Every
// difference, including a missing record, must be explicitly resolved.
export function compareReplicas({ tenantId, local, remote }) {
  mergeRecordSnapshots({ tenantId, base: [], local, remote });
  const left = new Map(local.map((record) => [record.id, record]));
  const right = new Map(remote.map((record) => [record.id, record]));
  const ids = [...new Set([...left.keys(), ...right.keys()])].sort();
  return structuredClone(ids.flatMap((id) => {
    const here = left.get(id) ?? null, there = right.get(id) ?? null;
    return isDeepStrictEqual(here, there) ? [] : [{ id, local: here, remote: there }];
  }));
}

export function resolveReplicaDifferences({ tenantId, local, remote, choices }) {
  const differences = compareReplicas({ tenantId, local, remote });
  if (!Array.isArray(choices) || choices.length !== differences.length) throw new Error("Choose a side for every sync difference");
  const selected = new Map();
  for (const choice of choices) {
    if (!choice || typeof choice.id !== "string" || !["local", "remote"].includes(choice.side) || selected.has(choice.id)) throw new Error("Invalid sync difference choice");
    selected.set(choice.id, choice.side);
  }
  if (differences.some((difference) => !selected.has(difference.id))) throw new Error("Choose a side for every sync difference");
  const result = new Map(local.map((record) => [record.id, record]));
  for (const difference of differences) {
    const chosen = selected.get(difference.id) === "local" ? difference.local : difference.remote;
    if (chosen) result.set(difference.id, chosen); else result.delete(difference.id);
  }
  return structuredClone([...result.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
