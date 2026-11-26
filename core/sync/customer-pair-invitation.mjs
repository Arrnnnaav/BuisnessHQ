import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { openPairInvitation, sealPairInvitation } from "./pair-invitation.mjs";
import { loadCustomerPairKey, storeCustomerPair } from "./customer-pair-key-store.mjs";
import { customerSnapshotHash } from "./customer-snapshot-hash.mjs";

const scope = (includeProjects) => `businessos.customer-work.pair.v${includeProjects ? 2 : 1}`;
function scopedPassword(password, includeProjects) {
  if (typeof password !== "string" || Buffer.byteLength(password) < 16 || Buffer.byteLength(password) > 1024) throw new Error("Pairing passphrase must contain 16 to 1024 bytes");
  return createHash("sha256").update(`businessos.customer-work.pair-password.v${includeProjects ? 2 : 1}\0`).update(password).digest("hex");
}

// Device identities and passphrase must be confirmed over a trusted channel.
export async function sealCustomerPairInvitation({ password, includeProjects = false, ...metadata }) {
  if (typeof includeProjects !== "boolean") throw new Error("Invalid customer sync scope");
  const invitation = await sealPairInvitation({ password: scopedPassword(password, includeProjects), ...metadata });
  return { scope: scope(includeProjects), invitation };
}

export async function openCustomerPairInvitation({ password, invitation, expected, includeProjects = false }) {
  if (typeof includeProjects !== "boolean" || !invitation || invitation.scope !== scope(includeProjects) || Object.keys(invitation).sort().join(",") !== "invitation,scope") throw new Error("Invalid customer pairing invitation");
  return openPairInvitation({ password: scopedPassword(password, includeProjects), invitation: invitation.invitation, expected });
}

// Pairing and challenge consumption occur inside the customer store's write.
export async function acceptCustomerPairInvitation({ vault, customers, tenantId, peerId, password, invitation }) {
  const challenge = customers.pendingCustomerSyncChallenge(tenantId);
  if (!challenge || challenge.peerId !== peerId || challenge.expiresAt <= Date.now()) throw new Error("Customer pairing request is unavailable or expired");
  const expected = { workspace: tenantId, sender: peerId, recipient: challenge.deviceId, baseHash: challenge.baseHash, challenge: challenge.token, expiresAt: challenge.expiresAt };
  const includeProjects = challenge.includeProjects ?? false;
  const key = await openCustomerPairInvitation({ password, invitation, expected, includeProjects });
  try { return await storeCustomerPair({ vault, customers, tenantId, deviceId: challenge.deviceId, peerId, key, challengeToken: challenge.token, includeProjects }); }
  finally { key.fill(0); }
}

export function customerPairRequest(challenge) {
  if (!challenge || challenge.expiresAt <= Date.now()) throw new Error("Customer pairing request is unavailable or expired");
  return { format: `businessos.customer-work.request.v${challenge.includeProjects ? 2 : 1}`, workspace: challenge.tenantId, sender: challenge.peerId, recipient: challenge.deviceId, baseHash: challenge.baseHash, challenge: challenge.token, expiresAt: challenge.expiresAt };
}

// A preview is advisory: preparation repeats the checks after the owner's choice.
export function inspectCustomerPairRequest({ customers, tenantId, deviceId, request }) {
  const id = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
  if (!request || Object.keys(request).sort().join(",") !== ["format", "workspace", "sender", "recipient", "baseHash", "challenge", "expiresAt"].sort().join(",") || !["businessos.customer-work.request.v1", "businessos.customer-work.request.v2"].includes(request.format) || !id(request.workspace) || !id(request.sender) || !id(request.recipient) || request.sender === request.recipient || !/^[a-f0-9]{64}$/.test(request.baseHash ?? "") || !/^[a-f0-9]{64}$/.test(request.challenge ?? "") || !Number.isSafeInteger(request.expiresAt) || request.expiresAt <= Date.now() || request.expiresAt > Date.now() + 15 * 60_000 || request.workspace !== tenantId || request.sender !== deviceId) throw new Error("Customer pairing request does not match this workspace or device, or has expired");
  const includeProjects = request.format === "businessos.customer-work.request.v2";
  const local = customers.records.filter((record) => record.tenantId === tenantId && (["contacts", "leads", "appointments", "quotes"].includes(record.kind) || (includeProjects && record.kind === "projects")));
  return { peerId: request.recipient, includeProjects, baseMatches: customerSnapshotHash(tenantId, local, { includeProjects }) === request.baseHash, expiresAt: request.expiresAt };
}

// Persist the pairing and exact encrypted invitation before the caller delivers it.
export async function prepareCustomerPairInvitation({ vault, customers, tenantId, deviceId, password, request, includeProjects = false }) {
  const preview = inspectCustomerPairRequest({ customers, tenantId, deviceId, request });
  if (typeof includeProjects !== "boolean" || includeProjects !== preview.includeProjects) throw new Error("Choose the matching customer sync scope before pairing");
  if (!preview.baseMatches) throw new Error("Customer baselines do not match");
  const pending = customers.pendingCustomerSyncInvitation(tenantId, request.recipient);
  if (pending) {
    if (!isDeepStrictEqual(pending.request, request)) throw new Error("A different customer invitation already exists");
    const verified = await openCustomerPairInvitation({ password, invitation: pending.invitation, expected: request, includeProjects });
    const saved = loadCustomerPairKey({ vault, customers, tenantId, peerId: request.recipient });
    try { if (!timingSafeEqual(verified, saved)) throw new Error("Customer invitation does not match its pairing key"); }
    finally { verified.fill(0); saved.fill(0); }
    return pending.invitation;
  }
  const key = randomBytes(32);
  try {
    const invitation = await sealCustomerPairInvitation({ password, ...request, key, includeProjects });
    await storeCustomerPair({ vault, customers, tenantId, deviceId, peerId: request.recipient, key, expectedBaseHash: request.baseHash, pendingInvitation: { request, invitation }, includeProjects });
    return invitation;
  } finally { key.fill(0); }
}
