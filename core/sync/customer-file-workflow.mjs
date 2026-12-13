import { decodeSyncTransfer, encodeSyncTransfer, readSyncTransfer, writeSyncTransfer } from "./file-transfer.mjs";
import { loadCustomerPairKey } from "./customer-pair-key-store.mjs";
import { reviewCustomerPacket, reviewCustomerReconciliation, reviewCustomerReconciliationSelections } from "./customer-packet-review.mjs";

// Review must be repeated after any local edit; the store revalidates the
// review under its write lock before applying the packet.
export async function exportCustomerSnapshotBytes(context, { retry = false, reconcile = false } = {}) {
  const key = loadCustomerPairKey(context);
  try {
    const message = retry ? context.customers.retryCustomerSyncSnapshot(context.tenantId, { peerId: context.peerId, key }) : await context.customers.createCustomerSyncSnapshot(context.tenantId, { peerId: context.peerId, key, reconcile });
    return { bytes: encodeSyncTransfer({ type: "customer-snapshot", message }), epoch: message.epoch, sequence: message.sequence };
  } finally { key.fill(0); }
}
export function reviewCustomerSnapshotBytes(context, bytes, { reconcile = false, choices = null, relationshipChoices = null } = {}) {
  if (!context.customers.customerSyncVerified(context.tenantId, context.peerId)) throw new Error("Verify the customer pairing code before syncing");
  const transfer = decodeSyncTransfer(bytes);
  if (transfer.type !== "customer-snapshot") throw new Error("Choose a customer snapshot file");
  const key = loadCustomerPairKey(context);
  try {
    const state = context.customers.customerSyncReviewState(context.tenantId, context.peerId);
    const args = { ...state, key, packet: transfer.message, choices, relationshipChoices };
    return reconcile ? (choices === null ? reviewCustomerReconciliation(args) : reviewCustomerReconciliationSelections(args)) : reviewCustomerPacket(args);
  } finally { key.fill(0); }
}
export async function importCustomerSnapshotBytes(context, bytes, { reviewToken, choices = null, relationshipChoices = null, selectionToken = null, requireSelectionReview = false, reconcile = false }) {
  const transfer = decodeSyncTransfer(bytes);
  if (transfer.type !== "customer-snapshot") throw new Error("Choose a customer snapshot file");
  const key = loadCustomerPairKey(context);
  try { return await context.customers.receiveCustomerSyncPacket(context.tenantId, { peerId: context.peerId, key, packet: transfer.message, reviewToken, choices, relationshipChoices, selectionToken, requireSelectionReview, reconcile }); }
  finally { key.fill(0); }
}
export async function exportCustomerCheckpointBytes(context, { retry = false } = {}) {
  if (!context.customers.customerSyncVerified(context.tenantId, context.peerId)) throw new Error("Verify the customer pairing code before syncing");
  const key = loadCustomerPairKey(context);
  try {
    const message = retry ? context.customers.lastCustomerSyncCheckpointProof(context.tenantId, context.peerId) : await context.customers.prepareCustomerSyncCheckpoint(context.tenantId, { peerId: context.peerId, key });
    if (!message) throw new Error("No completed customer checkpoint proof is available");
    return { bytes: encodeSyncTransfer({ type: "customer-checkpoint", message }), epoch: message.epoch };
  } finally { key.fill(0); }
}
export async function importCustomerCheckpointBytes(context, bytes) {
  const transfer = decodeSyncTransfer(bytes);
  if (transfer.type !== "customer-checkpoint") throw new Error("Choose a customer checkpoint file");
  const key = loadCustomerPairKey(context);
  try { return await context.customers.commitCustomerSyncCheckpoint(context.tenantId, { peerId: context.peerId, key, proof: transfer.message }); }
  finally { key.fill(0); }
}

// File adapters keep exclusive writes and reuse the same bounded byte path.
export async function exportCustomerSnapshotFile(context, path, options) {
  const { bytes, epoch, sequence } = await exportCustomerSnapshotBytes(context, options);
  await writeSyncTransfer(path, decodeSyncTransfer(bytes));
  return { epoch, sequence };
}
export async function reviewCustomerSnapshotFile(context, path, options) {
  if (!context.customers.customerSyncVerified(context.tenantId, context.peerId)) throw new Error("Verify the customer pairing code before syncing");
  return reviewCustomerSnapshotBytes(context, encodeSyncTransfer(await readSyncTransfer(path)), options);
}
export async function importCustomerSnapshotFile(context, path, options) {
  return importCustomerSnapshotBytes(context, encodeSyncTransfer(await readSyncTransfer(path)), options);
}
export async function exportCustomerCheckpointFile(context, path, options) {
  const { bytes, epoch } = await exportCustomerCheckpointBytes(context, options);
  await writeSyncTransfer(path, decodeSyncTransfer(bytes)); return { epoch };
}
export async function importCustomerCheckpointFile(context, path) {
  return importCustomerCheckpointBytes(context, encodeSyncTransfer(await readSyncTransfer(path)));
}
