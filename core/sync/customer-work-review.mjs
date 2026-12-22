import { createHash } from "node:crypto";
import { canonicalSyncJson } from "./snapshot-hash.mjs";
import { previewCustomerWorkMerge } from "./customer-work-preview.mjs";

const sorted = (records) => [...records].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Read-only review token. The caller must authenticate the remote packet and
// re-read the current local state inside its eventual write transaction.
export function reviewCustomerWork({ tenantId, base, local, remote, packetHash, choices = null, includeProjects = false }) {
  if (typeof packetHash !== "string" || !/^[a-f0-9]{64}$/.test(packetHash)) throw new Error("An authenticated packet hash is required");
  const preview = previewCustomerWorkMerge({ tenantId, base, local, remote, choices, includeProjects });
  const data = { format: `businessos.customer-review.v${includeProjects ? 2 : 1}`, tenantId, packetHash, base: sorted(base), local: sorted(local), remote: sorted(remote), choices };
  const reviewToken = createHash("sha256").update(canonicalSyncJson(data)).digest("hex");
  return { ...preview, reviewToken };
}

export function resolveReviewedCustomerWork({ reviewToken, relationshipChoices = null, ...input }) {
  const current = reviewCustomerWork(input);
  if (typeof reviewToken !== "string" || reviewToken !== current.reviewToken) throw Object.assign(new Error("Customer records or packet changed since review; review again"), { code: "SYNC_STALE" });
  return previewCustomerWorkMerge({ ...input, relationshipChoices });
}
