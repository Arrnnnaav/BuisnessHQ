import { createHash } from "node:crypto";
import { mergeRecordSnapshots } from "./record-merge.mjs";

// Canonical JSON prevents key or record ordering from creating false conflicts.
// This hash identifies content; it does not authenticate a peer or prove that
// the snapshot is a previously acknowledged common baseline.
export function canonicalSyncJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).includes(false)) throw new Error("Sync snapshots must contain only JSON values");
    return `[${value.map(canonicalSyncJson).join(",")}]`;
  }
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalSyncJson(value[key])}`).join(",")}}`;
  throw new Error("Sync snapshots must contain only JSON values");
}

export function taskSnapshotHash(tenantId, records) {
  // The merge validator rejects duplicate IDs and cross-workspace records.
  mergeRecordSnapshots({ tenantId, base: records, local: records, remote: records });
  const sorted = [...records].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return createHash("sha256").update(canonicalSyncJson({ format: "businessos.tasks.baseline.v1", tenantId, records: sorted })).digest("hex");
}
