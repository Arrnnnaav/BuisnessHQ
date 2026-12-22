import { decodeSyncTransfer, encodeSyncTransfer, readSyncTransfer, writeSyncTransfer } from "./file-transfer.mjs";
import { acceptCustomerPairInvitation, customerPairRequest, inspectCustomerPairRequest, prepareCustomerPairInvitation } from "./customer-pair-invitation.mjs";

// Internal only: device identities and passphrases must be verified through a
// trusted channel; transfer bytes do not authenticate the person sending them.
export async function createCustomerPairRequestBytes({ customers, tenantId, peerId, retry = false, includeProjects = false }) {
  if (typeof includeProjects !== "boolean") throw new Error("Invalid customer sync scope");
  const challenge = retry ? customers.pendingCustomerSyncChallenge(tenantId) : await customers.issueCustomerSyncChallenge(tenantId, peerId, { includeProjects });
  if (!challenge || challenge.peerId !== peerId || (challenge.includeProjects ?? false) !== includeProjects) throw new Error("Customer pairing request is unavailable");
  return { bytes: encodeSyncTransfer({ type: "customer-pair-request", message: customerPairRequest(challenge) }), deviceId: challenge.deviceId, expiresAt: challenge.expiresAt };
}
export function inspectCustomerPairRequestBytes(context, bytes) {
  const packet = decodeSyncTransfer(bytes);
  if (packet.type !== "customer-pair-request") throw new Error("Choose a customer pairing request file");
  return inspectCustomerPairRequest({ ...context, request: packet.message });
}
export async function createCustomerPairInvitationBytes(context, requestBytes) {
  const packet = decodeSyncTransfer(requestBytes);
  if (packet.type !== "customer-pair-request") throw new Error("Choose a customer pairing request file");
  const invitation = await prepareCustomerPairInvitation({ ...context, request: packet.message });
  return { bytes: encodeSyncTransfer({ type: "customer-pairing", message: invitation }), peerId: packet.message.recipient, expiresAt: packet.message.expiresAt };
}
export async function acceptCustomerPairInvitationBytes(context, bytes) {
  const packet = decodeSyncTransfer(bytes);
  if (packet.type !== "customer-pairing") throw new Error("Choose a customer pairing invitation file");
  return acceptCustomerPairInvitation({ ...context, invitation: packet.message });
}

// File adapters keep exclusive writes and reuse the bounded byte operations.
export async function writeCustomerPairRequest(context, path) {
  const { bytes, deviceId, expiresAt } = await createCustomerPairRequestBytes(context);
  await writeSyncTransfer(path, decodeSyncTransfer(bytes)); return { deviceId, expiresAt };
}
export async function writeCustomerPairInvitation(context, requestPath, invitationPath) {
  const requestBytes = encodeSyncTransfer(await readSyncTransfer(requestPath));
  const { bytes, peerId, expiresAt } = await createCustomerPairInvitationBytes(context, requestBytes);
  await writeSyncTransfer(invitationPath, decodeSyncTransfer(bytes)); return { peerId, expiresAt };
}
export async function inspectCustomerPairRequestFile(context, path) {
  return inspectCustomerPairRequestBytes(context, encodeSyncTransfer(await readSyncTransfer(path)));
}
export async function acceptCustomerPairInvitationFile(context, path) {
  return acceptCustomerPairInvitationBytes(context, encodeSyncTransfer(await readSyncTransfer(path)));
}
