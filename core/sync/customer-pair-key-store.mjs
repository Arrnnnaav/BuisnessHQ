import { randomUUID } from "node:crypto";
import { customerVerificationCode } from "./customer-pair-verification.mjs";

// Identity verification and invitation exchange must happen separately.
export async function storeCustomerPair({ vault, customers, tenantId, deviceId, peerId, key, challengeToken = null, expectedBaseHash = null, pendingInvitation = null, includeProjects = false }) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required");
  const keyRef = `customer_sync_${randomUUID()}`;
  await vault.set(tenantId, keyRef, key.toString("hex"));
  try { return await customers.initializeCustomerSyncPair(tenantId, { deviceId, peerId, key, keyRef, challengeToken, expectedBaseHash, pendingInvitation, includeProjects }); }
  catch (error) {
    try { await vault.remove(tenantId, keyRef); }
    catch (cleanup) { throw new AggregateError([error, cleanup], "Customer pairing failed and its unused vault key could not be removed"); }
    throw error;
  }
}
export function loadCustomerPairKey({ vault, customers, tenantId, peerId }) {
  const keyRef = customers.customerSyncKeyRef(tenantId, peerId);
  const encoded = keyRef && vault.get(tenantId, keyRef);
  if (typeof encoded !== "string" || !/^[a-f0-9]{64}$/.test(encoded)) throw new Error("Customer sync pairing key is unavailable");
  return Buffer.from(encoded, "hex");
}
// Compare through a trusted channel before exchanging customer data.
export function customerPairVerificationCode(context) {
  const key = loadCustomerPairKey(context);
  try {
    const { expected } = context.customers.customerSyncReviewState(context.tenantId, context.peerId);
    return customerVerificationCode(key, expected.workspace, expected.sender, expected.recipient, expected.includeProjects ?? false);
  } finally { key.fill(0); }
}
export async function confirmCustomerPairVerification(context, peerCode) {
  const key = loadCustomerPairKey(context);
  try { return await context.customers.confirmCustomerSyncVerification(context.tenantId, { peerId: context.peerId, key, peerCode }); }
  finally { key.fill(0); }
}
export async function disconnectCustomerPair({ vault, customers, tenantId, peerId }) {
  const expected = customers.customerSyncKeyRef(tenantId, peerId);
  if (!expected) throw new Error("Customer sync pairing key is unavailable");
  const { keyRef } = await customers.removeCustomerSyncPair(tenantId, peerId, expected);
  try { await vault.remove(tenantId, keyRef); return { disconnected: true, keyRemoved: true }; }
  catch { return { disconnected: true, keyRemoved: false }; }
}
