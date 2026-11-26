import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const LIMIT = 1_000_000;
const id = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
const validMeta = (m) => m && m.version === 1 && id(m.workspace) && id(m.sender) && id(m.recipient) && m.sender !== m.recipient && /^[a-f0-9]{64}$/.test(m.baseHash) && Number.isSafeInteger(m.epoch) && m.epoch >= 0 && Number.isSafeInteger(m.sequence) && m.sequence > 0;
const header = (m) => JSON.stringify({ version: 1, workspace: m.workspace, sender: m.sender, recipient: m.recipient, baseHash: m.baseHash, epoch: m.epoch, sequence: m.sequence });
export const syncPacketHash = (m) => createHash("sha256").update(JSON.stringify({ header: header(m), iv: m.iv, ciphertext: m.ciphertext, tag: m.tag })).digest("hex");
const keyCheck = (key) => { if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("A 32-byte pairing key is required"); };
const bytes = (value, size) => {
  if (typeof value !== "string" || value.length > Math.ceil(size / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error("Invalid encrypted snapshot");
  const result = Buffer.from(value, "base64");
  if (result.length > size || result.toString("base64") !== value) throw new Error("Invalid encrypted snapshot");
  return result;
};

// Pairing, trusted baseline storage and sequence persistence must be provided by
// the caller. This module does not implement a sync transport or replay database.
export function sealSnapshot(key, meta, records) {
  keyCheck(key);
  if (!validMeta(meta) || !Array.isArray(records) || records.length > 10000) throw new Error("Invalid sync snapshot");
  const plain = Buffer.from(JSON.stringify(records));
  if (plain.length > LIMIT) throw new Error("Sync snapshot is too large");
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(header(meta)));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { ...JSON.parse(header(meta)), iv: iv.toString("base64"), ciphertext: encrypted.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

export function openSnapshot(key, envelope, expected) {
  keyCheck(key);
  if (!validMeta(envelope) || !expected || envelope.workspace !== expected.workspace || envelope.sender !== expected.sender || envelope.recipient !== expected.recipient || envelope.baseHash !== expected.baseHash || envelope.epoch !== expected.epoch || !Number.isSafeInteger(expected.lastSequence) || expected.lastSequence < 0 || envelope.sequence <= expected.lastSequence) throw new Error("Sync snapshot does not match this pairing, baseline, epoch, or sequence");
  const iv = bytes(envelope.iv, 12), tag = bytes(envelope.tag, 16), ciphertext = bytes(envelope.ciphertext, LIMIT);
  if (iv.length !== 12 || tag.length !== 16) throw new Error("Invalid encrypted snapshot");
  let records;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(header(envelope))); decipher.setAuthTag(tag);
    records = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"));
  } catch { throw new Error("Sync snapshot authentication failed"); }
  if (!Array.isArray(records) || records.length > 10000) throw new Error("Invalid sync snapshot");
  return { sequence: envelope.sequence, records };
}
