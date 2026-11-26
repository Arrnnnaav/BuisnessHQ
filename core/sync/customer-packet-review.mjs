import { createHash } from "node:crypto";
import { CustomerWorkStore } from "../data/customer-work-store.mjs";
import { openCustomerSnapshot } from "./customer-snapshot-envelope.mjs";
import { customerSnapshotHash } from "./customer-snapshot-hash.mjs";
import { reviewCustomerWork, resolveReviewedCustomerWork } from "./customer-work-review.mjs";
import { checkCustomerWorkspaceMerge } from "./customer-workspace-check.mjs";
import { syncPacketHash } from "./snapshot-envelope.mjs";
import { canonicalSyncJson } from "./snapshot-hash.mjs";
import { compareReplicas, resolveReplicaDifferences } from "./record-merge.mjs";
import { previewCustomerWorkMerge } from "./customer-work-preview.mjs";

const syncedKinds = new Set(["contacts", "leads", "quotes", "appointments"]);
const sort = (records) => [...records].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Read-only building block. The caller must load trusted pairing state and
// repeat all checks inside the transaction that eventually commits the result.
function authenticatedInput({ key, packet, expected, base, localRecords, choices = null }) {
  const includeProjects = expected?.includeProjects ?? false;
  if (!expected || customerSnapshotHash(expected.workspace, base, { includeProjects }) !== expected.baseHash) throw new Error("Customer sync baseline does not match the pairing");
  if (!Array.isArray(localRecords)) throw new Error("A full local customer workspace is required");
  const workspace = localRecords.filter((record) => record?.tenantId === expected.workspace);
  if (workspace.some((record) => typeof record.id !== "string" || !record.id) || new Set(workspace.map((record) => record.id)).size !== workspace.length) throw new Error("Invalid local customer workspace");
  const local = workspace.filter((record) => syncedKinds.has(record.kind) || (includeProjects && record.kind === "projects"));
  const { records: remote, sequence } = openCustomerSnapshot(key, packet, expected);
  return { input: { tenantId: expected.workspace, base, local, remote, packetHash: syncPacketHash(packet), choices, includeProjects }, workspace, sequence };
}

const workspaceToken = (reviewToken, workspace) => createHash("sha256").update(canonicalSyncJson({ format: "businessos.customer-workspace-review.v1", reviewToken, workspace: sort(workspace) })).digest("hex");
function validateMerge(tenantId, workspace, merged, includeProjects) {
  checkCustomerWorkspaceMerge({ tenantId, localRecords: workspace, merged, includeProjects });
  new CustomerWorkStore().validateSyncRecords(tenantId, merged, { includeProjects });
}

export function reviewCustomerPacket(args) {
  const { input, workspace, sequence } = authenticatedInput(args);
  const review = reviewCustomerWork(input);
  const relationshipChoices = args.relationshipChoices ?? null;
  const resolved = relationshipChoices === null ? review : resolveReviewedCustomerWork({ ...input, reviewToken: review.reviewToken, relationshipChoices });
  if (resolved.merged) validateMerge(input.tenantId, workspace, resolved.merged, input.includeProjects);
  const changes = resolved.merged ? compareReplicas({ tenantId: input.tenantId, local: input.local, remote: resolved.merged }) : null;
  const reviewToken = workspaceToken(review.reviewToken, workspace);
  const affected = [...new Set((resolved.conflicts ?? []).flatMap((item) => Array.isArray(item.ids) ? item.ids : []))].sort();
  const local = new Map(input.local.map((record) => [record.id, record])), remote = new Map(input.remote.map((record) => [record.id, record]));
  const relationshipOptions = affected.map((id) => ({ id, local: local.get(id) ?? null, remote: remote.get(id) ?? null }));
  const relationshipSelectionToken = relationshipChoices !== null && resolved.merged ? createHash("sha256").update(canonicalSyncJson({ format: "businessos.customer-relationship-selection.v1", reviewToken, relationshipChoices })).digest("hex") : null;
  return { ...review, ...resolved, changes, relationshipOptions, relationshipSelectionToken, reviewToken, sequence };
}

export function resolveReviewedCustomerPacket({ reviewToken, relationshipChoices = null, ...args }) {
  const { input, workspace, sequence } = authenticatedInput(args);
  const review = reviewCustomerWork(input);
  if (typeof reviewToken !== "string" || reviewToken !== workspaceToken(review.reviewToken, workspace)) throw Object.assign(new Error("Customer workspace or packet changed since review; review again"), { code: "SYNC_STALE" });
  const result = resolveReviewedCustomerWork({ ...input, reviewToken: review.reviewToken, relationshipChoices });
  if (result.merged) validateMerge(input.tenantId, workspace, result.merged, input.includeProjects);
  return { ...result, sequence };
}

export function reviewCustomerReconciliation(args) {
  const { input, workspace, sequence } = authenticatedInput(args);
  // Check source snapshots and immutable record kinds before exposing choices.
  previewCustomerWorkMerge({ tenantId: input.tenantId, base: [], local: input.local, remote: input.remote, includeProjects: input.includeProjects });
  const differences = compareReplicas({ tenantId: input.tenantId, local: input.local, remote: input.remote });
  const token = createHash("sha256").update(canonicalSyncJson({ format: "businessos.customer-reconcile-review.v1", packetHash: input.packetHash, tenantId: input.tenantId, workspace: sort(workspace), remote: sort(input.remote) })).digest("hex");
  return { differences, reviewToken: token, sequence };
}

export function resolveCustomerReconciliation({ reviewToken, choices, ...args }) {
  const review = reviewCustomerReconciliation(args);
  if (reviewToken !== review.reviewToken) throw Object.assign(new Error("Customer workspace or packet changed since review; review again"), { code: "SYNC_STALE" });
  const { input, workspace, sequence } = authenticatedInput(args);
  const merged = resolveReplicaDifferences({ tenantId: input.tenantId, local: input.local, remote: input.remote, choices });
  // Both replicas' approved quote histories must survive an explicit choice.
  for (const prior of [input.local, input.remote]) previewCustomerWorkMerge({ tenantId: input.tenantId, base: prior, local: prior, remote: merged, includeProjects: input.includeProjects });
  validateMerge(input.tenantId, workspace, merged, input.includeProjects);
  return { merged, sequence };
}

// Bind a second-stage preview to the exact reconciliation choices before a UI
// offers an apply button. The store still rechecks the original review token.
export function reviewCustomerReconciliationSelections({ choices, ...args }) {
  const review = reviewCustomerReconciliation(args);
  const { merged } = resolveCustomerReconciliation({ ...args, reviewToken: review.reviewToken, choices });
  const { input } = authenticatedInput(args);
  const changes = compareReplicas({ tenantId: input.tenantId, local: input.local, remote: merged });
  const selectionToken = createHash("sha256").update(canonicalSyncJson({ format: "businessos.customer-reconcile-selection.v1", reviewToken: review.reviewToken, choices })).digest("hex");
  return { ...review, changes, selectionToken };
}
