import { createHash } from "node:crypto";
import { previewCustomerWorkMerge } from "./customer-work-preview.mjs";
import { canonicalSyncJson } from "./snapshot-hash.mjs";

// Content identity only; this does not authenticate a peer or establish that
// either side has acknowledged the baseline.
export function customerSnapshotHash(tenantId, records, { includeProjects = false } = {}) {
  const checked = previewCustomerWorkMerge({ tenantId, base: records, local: records, remote: records, includeProjects });
  if (!checked.merged || checked.conflicts.length) throw new Error("Invalid customer snapshot");
  const sorted = [...records].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return createHash("sha256").update(canonicalSyncJson({ format: includeProjects ? "businessos.customer-work.baseline.v2" : "businessos.customer-work.baseline.v1", tenantId, records: sorted })).digest("hex");
}
