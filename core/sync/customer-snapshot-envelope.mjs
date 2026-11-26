import { createHmac } from "node:crypto";
import { previewCustomerWorkMerge } from "./customer-work-preview.mjs";
import { openSnapshot, sealSnapshot } from "./snapshot-envelope.mjs";

const scope = (includeProjects) => `businessos.customer-work.snapshot.v${includeProjects ? 2 : 1}`;
const packetKeys = ["scope", "version", "workspace", "sender", "recipient", "baseHash", "epoch", "sequence", "iv", "ciphertext", "tag"];

function customerKey(pairKey, includeProjects) {
  if (!Buffer.isBuffer(pairKey) || pairKey.length !== 32) throw new Error("A 32-byte pairing key is required");
  return createHmac("sha256", pairKey).update(`businessos.customer-work.snapshot-key.v${includeProjects ? 2 : 1}`).digest();
}

function validateRecords(tenantId, records, includeProjects) {
  // This checks the supported collection boundary and relationships. It is not
  // complete schema validation and does not authorize a store write.
  const result = previewCustomerWorkMerge({ tenantId, base: records, local: records, remote: records, includeProjects });
  if (!result.merged || result.conflicts.length) throw new Error("Invalid customer snapshot");
}

// Internal only: caller owns authenticated pairing, independent customer-sync
// sequence state, baseline acknowledgment, and eventual transactional writes.
export function sealCustomerSnapshot(pairKey, meta, records, { includeProjects = false } = {}) {
  validateRecords(meta?.workspace, records, includeProjects);
  const key = customerKey(pairKey, includeProjects);
  try { return { scope: scope(includeProjects), ...sealSnapshot(key, meta, records) }; }
  finally { key.fill(0); }
}

export function openCustomerSnapshot(pairKey, packet, expected) {
  const includeProjects = expected?.includeProjects ?? false;
  if (typeof includeProjects !== "boolean" || !packet || typeof packet !== "object" || Array.isArray(packet) || Object.keys(packet).length !== packetKeys.length || packetKeys.some((key) => !Object.hasOwn(packet, key)) || packet.scope !== scope(includeProjects)) throw new Error("Invalid customer snapshot packet");
  const { scope: ignored, ...envelope } = packet;
  const key = customerKey(pairKey, includeProjects);
  try {
    const result = openSnapshot(key, envelope, expected);
    validateRecords(expected?.workspace, result.records, includeProjects);
    return result;
  } finally { key.fill(0); }
}
