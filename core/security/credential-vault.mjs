import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

export class CredentialVault {
  #pending = Promise.resolve();
  constructor({ stateFile, keyFile } = {}) { this.stateFile = stateFile; this.keyFile = keyFile; this.entries = {}; this.key = null; }
  async load() {
    await mkdir(dirname(this.stateFile), { recursive: true });
    try { this.entries = JSON.parse(await readFile(this.stateFile, "utf8")); }
    catch (error) { if (error.code !== "ENOENT") throw error; await this.save(); }
    let encoded;
    try { encoded = await readFile(this.keyFile, "utf8"); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (Object.keys(this.entries).length) throw new Error("Vault key is missing. Restore the original key before opening existing credentials.");
      encoded = randomBytes(32).toString("hex");
      try { await writeFile(this.keyFile, encoded, { mode: 0o600, flag: "wx" }); }
      catch (failure) { if (failure.code !== "EEXIST") throw failure; encoded = await readFile(this.keyFile, "utf8"); }
    }
    if (!/^[a-fA-F0-9]{64}$/.test(encoded.trim())) throw new Error("Vault key is invalid. Restore the original 32-byte key.");
    this.key = Buffer.from(encoded.trim(), "hex");
  }
  async save() { await writeJsonAtomically(this.stateFile, this.entries); }
  #commit(change) {
    // shortcut: this serializes one process; use database transactions before multiple server writers.
    const pending = this.#pending.catch(() => {}).then(async () => {
      const entries = { ...this.entries }; change(entries);
      await writeJsonAtomically(this.stateFile, entries);
      this.entries = entries;
    }); this.#pending = pending; return pending;
  }
  async set(ownerId, provider, secret) {
    if (!String(provider ?? "").trim() || !String(secret ?? "").trim()) throw new Error("Provider and credential are required");
    const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    await this.#commit((entries) => { entries[`${ownerId}:${provider}`] = { iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex"), value: encrypted.toString("hex"), updatedAt: new Date().toISOString() }; });
  }
  async remove(ownerId, providers) {
    const names = [providers].flat();
    if (!ownerId || !names.length || names.some((provider) => typeof provider !== "string" || !provider)) throw new Error("Owner and provider are required");
    await this.#commit((entries) => { for (const provider of names) delete entries[`${ownerId}:${provider}`]; });
  }
  has(ownerId, provider) { return Boolean(this.entries[`${ownerId}:${provider}`]); }
  get(ownerId, provider) { const entry = this.entries[`${ownerId}:${provider}`]; if (!entry) return null; const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(entry.iv, "hex")); decipher.setAuthTag(Buffer.from(entry.tag, "hex")); return Buffer.concat([decipher.update(Buffer.from(entry.value, "hex")), decipher.final()]).toString("utf8"); }
  status(ownerId) { return ["ollama", "gemini", "nvidia", "openrouter", "openai", "typesafe", "search_console", "wordpress_staging", "google", "whatsapp", "email", "meta", "website"].map((provider) => ({ provider, configured: provider === "ollama" || this.has(ownerId, provider) || (provider === "gemini" && this.has(ownerId, "ai")) })); }
}
