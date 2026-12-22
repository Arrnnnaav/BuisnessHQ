import { createHmac } from "node:crypto";

// Display on both devices and compare over an independently trusted channel.
export function customerVerificationCode(key, workspace, deviceId, peerId, includeProjects = false) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required");
  if (typeof includeProjects !== "boolean") throw new Error("Invalid customer sync scope");
  const devices = [deviceId, peerId].sort();
  const digest = createHmac("sha256", key).update(JSON.stringify([`businessos.customer-work.verify.v${includeProjects ? 2 : 1}`, workspace, ...devices])).digest("hex").slice(0, 12).toUpperCase();
  return digest.match(/.{4}/g).join("-");
}
