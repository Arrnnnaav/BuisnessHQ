import { decodeSyncTransfer, encodeSyncTransfer, readSyncTransfer, writeSyncTransfer } from "./file-transfer.mjs";
import { acceptPairedTaskSnapshot, commitPairedTaskCheckpoint, createPairedTaskSnapshot, loadTaskPairKey, preparePairedTaskCheckpoint, reconcilePairedTaskSnapshot, retryPairedTaskSnapshot } from "./pair-key-store.mjs";

// Internal only. Pairing and user review remain caller responsibilities.
export async function exportTaskSnapshotBytes(context, { retry = false, reconcile = false, requireRoundState = false } = {}) {
  if (retry && reconcile) throw new Error("Choose retry or reconciliation");
  const message = retry ? retryPairedTaskSnapshot(context) : await createPairedTaskSnapshot({ ...context, reconcile, requireRoundState });
  return { bytes: encodeSyncTransfer({ type: "snapshot", message }), sequence: message.sequence, epoch: message.epoch };
}

export function reviewTaskSnapshotBytes(context, bytes, options) {
  const packet = decodeSyncTransfer(bytes);
  if (packet.type !== "snapshot") throw new Error("Choose a task snapshot file");
  const key = loadTaskPairKey(context);
  try { return context.tasks.reviewSyncSnapshot(context.tenantId, context.peerId, key, packet.message, options); }
  finally { key.fill(0); }
}

export async function importTaskSnapshotBytes(context, bytes, { mode, expectedLocal, resolution = null, reviewToken = null, requireReview = false }) {
  if (!["first", "reconcile"].includes(mode)) throw new Error("Choose the sync review mode");
  const packet = decodeSyncTransfer(bytes);
  if (packet.type !== "snapshot") throw new Error("Choose a task snapshot file");
  const args = { ...context, envelope: packet.message, expectedLocal, resolution, reviewToken, requireReview };
  return mode === "first" ? acceptPairedTaskSnapshot(args) : reconcilePairedTaskSnapshot(args);
}

export async function exportTaskCheckpointBytes(context, { retry = false } = {}) {
  if (!context.tasks.syncPairVerified(context.tenantId, context.peerId)) throw new Error("Verify the task pairing code before syncing");
  const message = retry ? context.tasks.lastSyncCheckpointProof(context.tenantId, context.peerId) : await preparePairedTaskCheckpoint(context);
  if (!message) throw new Error("No completed checkpoint proof is available");
  return { bytes: encodeSyncTransfer({ type: "checkpoint", message }), epoch: message.epoch };
}

export async function importTaskCheckpointBytes(context, bytes) {
  const packet = decodeSyncTransfer(bytes);
  if (packet.type !== "checkpoint") throw new Error("Choose a checkpoint file");
  return commitPairedTaskCheckpoint({ ...context, proof: packet.message });
}

// Internal file adapters retain exclusive writes while sharing the bounded byte path.
export async function exportTaskSnapshotFile(context, path, options) {
  const { bytes, epoch, sequence } = await exportTaskSnapshotBytes(context, options);
  await writeSyncTransfer(path, decodeSyncTransfer(bytes)); return { epoch, sequence };
}
export async function importTaskSnapshotFile(context, path, options) {
  return importTaskSnapshotBytes(context, encodeSyncTransfer(await readSyncTransfer(path)), options);
}
export async function exportTaskCheckpointFile(context, path, options) {
  const { bytes, epoch } = await exportTaskCheckpointBytes(context, options);
  await writeSyncTransfer(path, decodeSyncTransfer(bytes)); return { epoch };
}
export async function importTaskCheckpointFile(context, path) {
  return importTaskCheckpointBytes(context, encodeSyncTransfer(await readSyncTransfer(path)));
}
