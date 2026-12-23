import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const MAX_FILE = 8_000_000;
// Encrypted backups hold 192 MiB in all, so saved bill files stop well before a backup would fail.
const MAX_TOTAL = 128 * 1024 * 1024;
const TYPES = {
  png: { mimeType: "image/png", valid: (data) => data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  jpg: { mimeType: "image/jpeg", valid: (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff },
  webp: { mimeType: "image/webp", valid: (data) => data.subarray(0, 4).toString("latin1") === "RIFF" && data.subarray(8, 12).toString("latin1") === "WEBP" },
  pdf: { mimeType: "application/pdf", valid: (data) => data.subarray(0, 1024).includes("%PDF-") },
};

// One photo or PDF per supplier bill, kept as <bill id>.<type>. The caller must first check that
// the bill belongs to the signed-in owner.
export class BillFiles {
  #pending = Promise.resolve();
  constructor({ root, maxTotal = MAX_TOTAL }) { this.root = resolve(root); this.maxTotal = maxTotal; }
  #path(billId, extension) { if (!/^[0-9a-f-]{36}$/.test(billId)) fail("Bill not found", 404); return resolve(this.root, `${billId}.${extension}`); }

  async info(billId) {
    for (const [extension, { mimeType }] of Object.entries(TYPES)) {
      const path = this.#path(billId, extension);
      try { return { path, extension, mimeType, bytes: (await stat(path)).size }; } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    return null;
  }

  // Saves run one at a time, so two at once cannot pass the space check together.
  save(billId, input) { const saved = this.#pending.catch(() => {}).then(() => this.#save(billId, input)); this.#pending = saved; return saved; }

  async #save(billId, { mimeType, dataBase64 } = {}) {
    const [extension, type] = Object.entries(TYPES).find(([, item]) => item.mimeType === mimeType) ?? fail("Choose a photo or PDF of the bill (JPG, PNG, WebP or PDF)");
    if (typeof dataBase64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) fail("The bill file is invalid");
    const data = Buffer.from(dataBase64, "base64");
    if (data.length > MAX_FILE) fail("The bill file must be under 8 MB");
    if (!type.valid(data)) fail("The bill file does not match its type");
    const current = await this.info(billId);
    if (current) {
      if (current.mimeType === mimeType && data.equals(await readFile(current.path))) return current; // a retry after a lost reply
      fail("This bill already has a saved file. Remove it first.", 409);
    }
    await mkdir(this.root, { recursive: true });
    let total = data.length;
    for (const name of await readdir(this.root)) total += (await stat(resolve(this.root, name))).size;
    if (total > this.maxTotal) fail("There is no room for more saved bill files. Together they can use 128 MB, so that backups keep working.", 409);
    const temporary = resolve(this.root, `${billId}.${randomUUID()}.tmp`); let handle;
    try {
      handle = await open(temporary, "wx", 0o600); await handle.writeFile(data); await handle.sync(); await handle.close(); handle = null;
      await rename(temporary, this.#path(billId, extension));
    } finally { await handle?.close(); await rm(temporary, { force: true }); }
    return this.info(billId);
  }

  async read(billId) { const info = await this.info(billId); if (!info) fail("This bill has no saved file", 404); return { ...info, data: await readFile(info.path) }; }
  async remove(billId) { const info = await this.info(billId); if (!info) fail("This bill has no saved file", 404); await rm(info.path); return { removed: true }; }
}
