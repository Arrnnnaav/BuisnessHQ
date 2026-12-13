import { randomBytes } from "node:crypto";
import { decodeSyncTransfer, encodeSyncTransfer, readSyncTransfer, writeSyncTransfer } from "./file-transfer.mjs";
import { openPairInvitation, sealPairInvitation } from "./pair-invitation.mjs";
import { storeTaskPair } from "./pair-key-store.mjs";
import { taskSnapshotHash } from "./snapshot-hash.mjs";

// Internal workflow: the caller must authenticate device identities and share the
// passphrase separately. It is not an owner-facing or independently audited API.
export async function createTaskPairRequestBytes({ tasks, tenantId, peerId, retry = false, preventReplace = false }) {
  const challenge = retry ? tasks.pendingSyncChallenge(tenantId) : await tasks.issueSyncChallenge(tenantId, peerId, { preventReplace });
  if (!challenge || challenge.peerId !== peerId || challenge.expiresAt <= Date.now()) throw new Error("Pairing request is unavailable or expired");
  const message = { format: "businessos.task-sync.request.v1", workspace: tenantId, sender: peerId, recipient: challenge.deviceId, baseHash: challenge.baseHash, challenge: challenge.token, expiresAt: challenge.expiresAt };
  return { bytes: encodeSyncTransfer({ type: "pair-request", message }), deviceId: challenge.deviceId, expiresAt: challenge.expiresAt };
}

function taskPairRequest({ tenantId, deviceId }, requestBytes) {
  const transfer = decodeSyncTransfer(requestBytes);
  if (transfer.type !== "pair-request") throw new Error("Choose a pairing request file");
  const request = transfer.message;
  if (request.workspace !== tenantId || request.sender !== deviceId || request.expiresAt <= Date.now()) throw new Error("Pairing request does not match this workspace or device, or has expired");
  return request;
}

// The request is unauthenticated. This preview does not establish device identity.
export function inspectTaskPairRequestBytes({ tasks, tenantId, deviceId }, requestBytes) {
  const request = taskPairRequest({ tenantId, deviceId }, requestBytes);
  return { peerId: request.recipient, expiresAt: request.expiresAt, baseMatches: taskSnapshotHash(tenantId, tasks.list(tenantId)) === request.baseHash };
}

export async function createTaskPairInvitationBytes({ vault, tasks, tenantId, deviceId, password }, requestBytes) {
  const request = taskPairRequest({ tenantId, deviceId }, requestBytes);
  const base = tasks.list(tenantId);
  if (taskSnapshotHash(tenantId, base) !== request.baseHash) throw new Error("Task baselines do not match; do not pair these workspaces");
  let pending = tasks.pendingSyncInvitation(tenantId, request.recipient);
  if (pending) {
    if (JSON.stringify(pending.request) !== JSON.stringify(request)) throw new Error("A different invitation already exists for this device");
    const verified = await openPairInvitation({ password, invitation: pending.invitation, expected: request });
    verified.fill(0);
  } else {
    const key = randomBytes(32);
    try {
      const invitation = await sealPairInvitation({ password, workspace: tenantId, sender: deviceId, recipient: request.recipient, baseHash: request.baseHash, challenge: request.challenge, expiresAt: request.expiresAt, key });
      pending = { request, invitation };
      await storeTaskPair({ vault, tasks, tenantId, deviceId, peerId: request.recipient, base, key, pendingInvitation: pending });
    } finally { key.fill(0); }
  }
  return { bytes: encodeSyncTransfer({ type: "pairing", message: pending.invitation }), peerId: request.recipient, expiresAt: request.expiresAt };
}

export async function acceptTaskPairInvitationBytes({ vault, tasks, tenantId, peerId, password }, bytes) {
  const challenge = tasks.pendingSyncChallenge(tenantId);
  if (!challenge || challenge.peerId !== peerId || challenge.expiresAt <= Date.now()) throw new Error("Pairing request is unavailable or expired");
  const transfer = decodeSyncTransfer(bytes);
  if (transfer.type !== "pairing") throw new Error("Choose a pairing invitation file");
  const base = tasks.list(tenantId);
  const expected = { workspace: tenantId, sender: peerId, recipient: challenge.deviceId, baseHash: taskSnapshotHash(tenantId, base), challenge: challenge.token, expiresAt: challenge.expiresAt };
  const key = await openPairInvitation({ password, invitation: transfer.message, expected });
  try { return await storeTaskPair({ vault, tasks, tenantId, deviceId: challenge.deviceId, peerId, base, key, challengeToken: challenge.token }); }
  finally { key.fill(0); }
}

export async function writePairRequest(context, path) {
  const { bytes, deviceId, expiresAt } = await createTaskPairRequestBytes(context);
  await writeSyncTransfer(path, decodeSyncTransfer(bytes)); return { deviceId, expiresAt };
}
export async function writePairInvitation(context, requestPath, invitationPath) {
  const { bytes, peerId, expiresAt } = await createTaskPairInvitationBytes(context, encodeSyncTransfer(await readSyncTransfer(requestPath)));
  await writeSyncTransfer(invitationPath, decodeSyncTransfer(bytes)); return { peerId, expiresAt };
}
export async function acceptPairInvitation(context, path) {
  return acceptTaskPairInvitationBytes(context, encodeSyncTransfer(await readSyncTransfer(path)));
}

// Explicit cancellation may disconnect a recipient that already accepted but
// has not exchanged a snapshot. The caller must make that consequence clear.
export async function cancelPairInvitation({ vault, tasks, tenantId, peerId, expectedChallenge }) {
  const expectedKeyRef = tasks.syncPairKeyRef(tenantId, peerId);
  const { keyRef } = await tasks.cancelPendingSyncInvitation(tenantId, peerId, expectedChallenge, expectedKeyRef);
  try { await vault.remove(tenantId, keyRef); return { canceled: true, keyRemoved: true }; }
  catch { return { canceled: true, keyRemoved: false }; }
}
