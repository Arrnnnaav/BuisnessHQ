import { createCipheriv, createDecipheriv, randomBytes, scrypt as derive } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(derive);
const FORMAT = "businessos.task-sync.pair.v1";
const id = (value) => typeof value === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(value);
const hash = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function passwordCheck(password) {
  if (typeof password !== "string" || Buffer.byteLength(password) < 16 || Buffer.byteLength(password) > 1024) throw new Error("Pairing passphrase must contain 16 to 1024 bytes");
}
function metaCheck(meta) {
  return meta && id(meta.workspace) && id(meta.sender) && id(meta.recipient) && meta.sender !== meta.recipient && hash(meta.baseHash) && hash(meta.challenge) && Number.isSafeInteger(meta.expiresAt);
}
function decode(value, limit) {
  if (typeof value !== "string" || value.length > Math.ceil(limit / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error("Invalid pairing invitation");
  const result = Buffer.from(value, "base64");
  if (result.length > limit || result.toString("base64") !== value) throw new Error("Invalid pairing invitation");
  return result;
}

// Caller must verify both devices and establish an equal, trusted baseline. The
// invitation does not authenticate a human or provide pairing/revocation UX.
export async function sealPairInvitation({ password, workspace, sender, recipient, baseHash, challenge, expiresAt, key }) {
  passwordCheck(password);
  if (!metaCheck({ workspace, sender, recipient, baseHash, challenge, expiresAt }) || expiresAt <= Date.now() || expiresAt > Date.now() + 15 * 60_000 || !Buffer.isBuffer(key) || key.length !== 32) throw new Error("Invalid or expired pairing invitation");
  const salt = randomBytes(16), iv = randomBytes(12), derived = await scrypt(password, salt, 32);
  try {
    const cipher = createCipheriv("aes-256-gcm", derived, iv); cipher.setAAD(Buffer.from(FORMAT));
    const plain = Buffer.from(JSON.stringify({ workspace, sender, recipient, baseHash, challenge, expiresAt, key: key.toString("hex") }));
    const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
    return { format: FORMAT, salt: salt.toString("base64"), iv: iv.toString("base64"), ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
  } finally { derived.fill(0); }
}

export async function openPairInvitation({ password, invitation, expected }) {
  passwordCheck(password);
  if (!invitation || invitation.format !== FORMAT || !expected || !metaCheck(expected)) throw new Error("Invalid pairing invitation");
  const salt = decode(invitation.salt, 16), iv = decode(invitation.iv, 12), tag = decode(invitation.tag, 16), ciphertext = decode(invitation.ciphertext, 2048);
  if (salt.length !== 16 || iv.length !== 12 || tag.length !== 16) throw new Error("Invalid pairing invitation");
  const derived = await scrypt(password, salt, 32);
  let data;
  try {
    const decipher = createDecipheriv("aes-256-gcm", derived, iv); decipher.setAAD(Buffer.from(FORMAT)); decipher.setAuthTag(tag);
    data = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"));
  } catch { throw new Error("Pairing invitation authentication failed"); }
  finally { derived.fill(0); }
  if (!metaCheck(data) || data.expiresAt <= Date.now() || typeof data.key !== "string" || !/^[a-f0-9]{64}$/.test(data.key) || ["workspace", "sender", "recipient", "baseHash", "challenge", "expiresAt"].some((field) => data[field] !== expected[field])) throw new Error("Pairing invitation does not match this device or baseline, or has expired");
  return Buffer.from(data.key, "hex");
}
