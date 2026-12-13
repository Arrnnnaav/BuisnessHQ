import { createHmac } from "node:crypto";
import { createCheckpointProof, verifyCheckpointProof } from "./checkpoint-proof.mjs";

const scope = "businessos.customer-work.checkpoint.v1";
function customerKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required");
  return createHmac("sha256", key).update("businessos.customer-work.checkpoint-key.v1").digest();
}
export function createCustomerCheckpointProof(key, metadata) {
  const derived = customerKey(key);
  try { return { scope, ...createCheckpointProof(derived, metadata) }; } finally { derived.fill(0); }
}
export function verifyCustomerCheckpointProof(key, proof, expected) {
  if (!proof || proof.scope !== scope || Object.keys(proof).sort().join(",") !== ["scope", "version", "workspace", "sender", "recipient", "epoch", "baseHash", "nextHash", "mac"].sort().join(",")) throw new Error("Invalid customer checkpoint proof");
  const { scope: ignored, ...inner } = proof, derived = customerKey(key);
  try { return verifyCheckpointProof(derived, inner, expected); } finally { derived.fill(0); }
}
