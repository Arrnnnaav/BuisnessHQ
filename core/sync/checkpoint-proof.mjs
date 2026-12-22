import { createHmac, timingSafeEqual } from "node:crypto";

const id = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
const hash = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const valid = (m) => m && m.version === 1 && id(m.workspace) && id(m.sender) && id(m.recipient) && m.sender !== m.recipient && Number.isSafeInteger(m.epoch) && m.epoch >= 0 && hash(m.baseHash) && hash(m.nextHash);
const payload = (m) => JSON.stringify({ domain: "businessos.task-sync.checkpoint.v1", version: 1, workspace: m.workspace, sender: m.sender, recipient: m.recipient, epoch: m.epoch, baseHash: m.baseHash, nextHash: m.nextHash });
function mac(key, metadata) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required");
  const derived = createHmac("sha256", key).update("businessos.task-sync.checkpoint-key.v1").digest();
  try { return createHmac("sha256", derived).update(payload(metadata)).digest(); }
  finally { derived.fill(0); }
}

// The caller is responsible for recording the epoch and local confirmation in
// the same transaction as the baseline change. Proof alone does not advance it.
export function createCheckpointProof(key, metadata) {
  if (!valid(metadata)) throw new Error("Invalid checkpoint metadata");
  return { version: 1, workspace: metadata.workspace, sender: metadata.sender, recipient: metadata.recipient, epoch: metadata.epoch, baseHash: metadata.baseHash, nextHash: metadata.nextHash, mac: mac(key, metadata).toString("hex") };
}

export function verifyCheckpointProof(key, proof, expected) {
  if (!valid(proof) || !valid(expected) || ["workspace", "sender", "recipient", "epoch", "baseHash", "nextHash"].some((field) => proof[field] !== expected[field]) || !hash(proof.mac)) throw new Error("Checkpoint does not match this pairing or baseline");
  if (!timingSafeEqual(mac(key, proof), Buffer.from(proof.mac, "hex"))) throw new Error("Checkpoint authentication failed");
  return true;
}
