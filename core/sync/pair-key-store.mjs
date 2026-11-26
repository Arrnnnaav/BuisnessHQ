import { randomUUID } from "node:crypto";

// This is not a pairing protocol: the caller must authenticate the peer and
// shared key out of band. Unique vault references make failed setup cleanup safe.
export async function storeTaskPair({ vault, tasks, tenantId, deviceId, peerId, base, key, challengeToken = null, pendingInvitation = null }) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required");
  const keyRef = `task_sync_${randomUUID()}`;
  await vault.set(tenantId, keyRef, key.toString("hex"));
  try { return await tasks.initializeSyncPair(tenantId, { deviceId, peerId, base, key, keyRef, challengeToken, pendingInvitation }); }
  catch (error) {
    try { await vault.remove(tenantId, keyRef); }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Sync pairing failed and its unused vault key could not be removed"); }
    throw error;
  }
}

export function loadTaskPairKey({ vault, tasks, tenantId, peerId }) {
  const keyRef = tasks.syncPairKeyRef(tenantId, peerId);
  if (!keyRef) throw new Error("Sync pairing key is unavailable");
  const encoded = vault.get(tenantId, keyRef);
  if (typeof encoded !== "string" || !/^[a-f0-9]{64}$/.test(encoded)) throw new Error("Sync pairing key is unavailable");
  return Buffer.from(encoded, "hex");
}
export function taskPairVerificationCode(context) {
  const key = loadTaskPairKey(context);
  try { return context.tasks.syncVerificationCode(context.tenantId, context.peerId, key); }
  finally { key.fill(0); }
}
export async function confirmTaskPairVerification(context, peerCode) {
  const key = loadTaskPairKey(context);
  try { return await context.tasks.confirmSyncVerification(context.tenantId, context.peerId, key, peerCode); }
  finally { key.fill(0); }
}

// Remove authorization first. A failed vault cleanup may leave an encrypted
// orphan, but cannot leave this device accepting the disconnected peer.
export async function disconnectTaskPair({ vault, tasks, tenantId, peerId }) {
  const expectedKeyRef = tasks.syncPairKeyRef(tenantId, peerId);
  if (!expectedKeyRef) throw new Error("Sync pairing key is unavailable");
  const { keyRef } = await tasks.removeSyncPair(tenantId, peerId, expectedKeyRef);
  try { await vault.remove(tenantId, keyRef); return { disconnected: true, keyRemoved: true }; }
  catch { return { disconnected: true, keyRemoved: false }; }
}

export async function acceptPairedTaskSnapshot({ vault, tasks, tenantId, peerId, envelope, expectedLocal, resolution = null, reviewToken = null, requireReview = false }) {
  const key = loadTaskPairKey({ vault, tasks, tenantId, peerId });
  try { return await tasks.acceptSyncSnapshot(tenantId, peerId, key, envelope, expectedLocal, resolution, { reviewToken, requireReview }); }
  finally { key.fill(0); }
}

export async function reconcilePairedTaskSnapshot({ vault, tasks, tenantId, peerId, envelope, expectedLocal, resolution = null, reviewToken = null, requireReview = false }) {
  const key = loadTaskPairKey({ vault, tasks, tenantId, peerId });
  try { return await tasks.reconcileSyncSnapshot(tenantId, peerId, key, envelope, expectedLocal, resolution, { reviewToken, requireReview }); }
  finally { key.fill(0); }
}

export async function createPairedTaskSnapshot({ vault, tasks, tenantId, peerId, requireRoundState = false, reconcile = false }) {
  const key = loadTaskPairKey({ vault, tasks, tenantId, peerId });
  try { return await tasks.createSyncSnapshot(tenantId, peerId, key, { requireRoundState, reconcile }); }
  finally { key.fill(0); }
}

export function retryPairedTaskSnapshot({ vault, tasks, tenantId, peerId }) {
  const key = loadTaskPairKey({ vault, tasks, tenantId, peerId });
  try { return tasks.retrySyncSnapshot(tenantId, peerId, key); }
  finally { key.fill(0); }
}

export async function preparePairedTaskCheckpoint({ vault, tasks, tenantId, peerId }) {
  const key = loadTaskPairKey({ vault, tasks, tenantId, peerId });
  try { return await tasks.prepareSyncCheckpoint(tenantId, peerId, key); }
  finally { key.fill(0); }
}

export async function commitPairedTaskCheckpoint({ vault, tasks, tenantId, peerId, proof }) {
  const key = loadTaskPairKey({ vault, tasks, tenantId, peerId });
  try { return await tasks.commitSyncCheckpoint(tenantId, peerId, key, proof); }
  finally { key.fill(0); }
}
