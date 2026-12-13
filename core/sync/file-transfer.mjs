import { open } from "node:fs/promises";

const MAX_FILE_BYTES = 1_400_000;
const SNAPSHOT_KEYS = ["version", "workspace", "sender", "recipient", "baseHash", "epoch", "sequence", "iv", "ciphertext", "tag"];
const CUSTOMER_SNAPSHOT_KEYS = ["scope", ...SNAPSHOT_KEYS];
const CHECKPOINT_KEYS = ["version", "workspace", "sender", "recipient", "epoch", "baseHash", "nextHash", "mac"];
const PAIRING_KEYS = ["format", "salt", "iv", "ciphertext", "tag"];
const REQUEST_KEYS = ["format", "workspace", "sender", "recipient", "baseHash", "challenge", "expiresAt"];
const sameKeys = (object, keys) => object && typeof object === "object" && !Array.isArray(object) && Object.keys(object).length === keys.length && keys.every((key) => Object.hasOwn(object, key));
const id = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
const hex = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const base64 = (value, maximum) => typeof value === "string" && value.length <= Math.ceil(maximum / 3) * 4 && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value) && Buffer.from(value, "base64").toString("base64") === value && Buffer.byteLength(value, "base64") <= maximum;

function encode(type, message) {
  const keys = type === "snapshot" ? SNAPSHOT_KEYS : type === "customer-snapshot" ? CUSTOMER_SNAPSHOT_KEYS : type === "checkpoint" ? CHECKPOINT_KEYS : type === "customer-checkpoint" ? ["scope", ...CHECKPOINT_KEYS] : type === "pairing" ? PAIRING_KEYS : type === "customer-pairing" ? ["scope", "invitation"] : ["pair-request", "customer-pair-request"].includes(type) ? REQUEST_KEYS : null;
  if (!keys || !sameKeys(message, keys)) throw new Error("Invalid sync transfer packet");
  if (type === "customer-snapshot" && !["businessos.customer-work.snapshot.v1", "businessos.customer-work.snapshot.v2"].includes(message.scope)) throw new Error("Invalid sync transfer packet");
  if (type === "customer-checkpoint" && message.scope !== "businessos.customer-work.checkpoint.v1") throw new Error("Invalid sync transfer packet");
  if (["pair-request", "customer-pair-request"].includes(type)) {
    const formats = type === "pair-request" ? ["businessos.task-sync.request.v1"] : ["businessos.customer-work.request.v1", "businessos.customer-work.request.v2"];
    if (!formats.includes(message.format) || !id(message.workspace) || !id(message.sender) || !id(message.recipient) || message.sender === message.recipient || !hex(message.baseHash) || !hex(message.challenge) || !Number.isSafeInteger(message.expiresAt)) throw new Error("Invalid sync transfer packet");
    return Buffer.from(JSON.stringify({ format: "businessos.sync.transfer.v1", type, message }));
  }
  if (type === "customer-pairing") {
    if (!["businessos.customer-work.pair.v1", "businessos.customer-work.pair.v2"].includes(message.scope)) throw new Error("Invalid sync transfer packet");
    encode("pairing", message.invitation);
    return Buffer.from(JSON.stringify({ format: "businessos.sync.transfer.v1", type, message }));
  }
  if (type === "pairing") {
    if (message.format !== "businessos.task-sync.pair.v1" || !base64(message.salt, 16) || Buffer.byteLength(message.salt, "base64") !== 16 || !base64(message.iv, 12) || Buffer.byteLength(message.iv, "base64") !== 12 || !base64(message.tag, 16) || Buffer.byteLength(message.tag, "base64") !== 16 || !base64(message.ciphertext, 2048)) throw new Error("Invalid sync transfer packet");
    return Buffer.from(JSON.stringify({ format: "businessos.sync.transfer.v1", type, message }));
  }
  if (message.version !== 1 || !id(message.workspace) || !id(message.sender) || !id(message.recipient) || message.sender === message.recipient || !hex(message.baseHash) || !Number.isSafeInteger(message.epoch) || message.epoch < 0) throw new Error("Invalid sync transfer packet");
  if (["checkpoint", "customer-checkpoint"].includes(type) ? !hex(message.nextHash) || !hex(message.mac) : !Number.isSafeInteger(message.sequence) || message.sequence < 1 || !base64(message.iv, 12) || Buffer.byteLength(message.iv, "base64") !== 12 || !base64(message.tag, 16) || Buffer.byteLength(message.tag, "base64") !== 16 || !base64(message.ciphertext, 1_000_000)) throw new Error("Invalid sync transfer packet");
  // Transport checks only shape and size. The recipient must authenticate every
  // snapshot or checkpoint before using any content.
  const data = Buffer.from(JSON.stringify({ format: "businessos.sync.transfer.v1", type, message }));
  if (data.length > MAX_FILE_BYTES) throw new Error("Sync transfer file is too large");
  return data;
}

// Transport validation only. Callers must authenticate the decoded message and
// revalidate any reviewed data before committing it.
export function encodeSyncTransfer({ type, message }) {
  return encode(type, message);
}

export function decodeSyncTransfer(bytes) {
  if (!Buffer.isBuffer(bytes)) throw new Error("Invalid sync transfer data");
  if (bytes.length > MAX_FILE_BYTES) throw new Error("Invalid or oversized sync transfer file");
  let parsed;
  try { parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new Error("Invalid sync transfer file"); }
  if (!sameKeys(parsed, ["format", "type", "message"]) || parsed.format !== "businessos.sync.transfer.v1") throw new Error("Invalid sync transfer file");
  encode(parsed.type, parsed.message);
  return { type: parsed.type, message: parsed.message };
}

export async function writeSyncTransfer(path, { type, message }) {
  const data = encodeSyncTransfer({ type, message });
  const file = await open(path, "wx", 0o600);
  try { await file.writeFile(data); await file.sync(); }
  finally { await file.close(); }
  // If the write failed or was interrupted, the exclusive-created file may be
  // incomplete; keep it for inspection and retry using a different filename.
  return { bytes: data.length };
}

export async function readSyncTransfer(path) {
  const file = await open(path, "r");
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_FILE_BYTES) throw new Error("Invalid or oversized sync transfer file");
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    let used = 0;
    while (used < buffer.length) {
      const { bytesRead } = await file.read(buffer, used, buffer.length - used, null);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used > MAX_FILE_BYTES) throw new Error("Invalid or oversized sync transfer file");
    return decodeSyncTransfer(buffer.subarray(0, used));
  } finally { await file.close(); }
}
