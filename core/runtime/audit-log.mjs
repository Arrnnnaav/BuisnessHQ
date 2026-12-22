import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, copyFileSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const normalize = (entry, previous) => {
  const normalized = { id: entry.id ?? randomUUID(), timestamp: entry.timestamp ?? new Date().toISOString(), ...entry, previousHash: previous?.hash ?? null };
  // The chain hash is reserved; hashing a caller-supplied hash and then
  // replacing it would create an event that cannot verify after writing.
  delete normalized.hash;
  normalized.hash = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
  return normalized;
};

export function checkAuditChain(entries) {
  let previousHash = null;
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || typeof entry.hash !== "string" || entry.previousHash !== previousHash) return false;
    const { hash, ...content } = entry;
    if (createHash("sha256").update(JSON.stringify(content)).digest("hex") !== hash) return false;
    previousHash = hash;
  }
  return true;
}

export class AuditLog {
  #entries = [];
  #writeFailed = false;
  #integrity = true;

  constructor({ stateFile, append = appendFileSync } = {}) {
    this.stateFile = stateFile;
    this.append = append;
    if (stateFile && existsSync(stateFile)) {
      const raw = readFileSync(stateFile, "utf8");
      let content = raw;
      let recovery = null;
      if (raw && !raw.endsWith("\n")) {
        const boundary = raw.lastIndexOf("\n");
        const prefix = raw.slice(0, boundary + 1);
        // Validate all complete lines before touching the original file.
        prefix.split(/\r?\n/).filter(Boolean).forEach((line) => JSON.parse(line));
        try { JSON.parse(raw.slice(boundary + 1)); content = `${raw}\n`; recovery = "missing-final-newline"; }
        catch { content = prefix; recovery = "incomplete-final-event"; }
      }
      this.#entries = content.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
      this.#integrity = checkAuditChain(this.#entries);
      if (recovery) {
        const event = normalize({ action: "audit.tail-recovered", outcome: recovery }, this.#entries.at(-1));
        const original = `${stateFile}.recovery-${randomUUID()}`;
        const temporary = `${stateFile}.${randomUUID()}.tmp`;
        copyFileSync(stateFile, original, constants.COPYFILE_EXCL);
        try { writeFileSync(temporary, `${content}${JSON.stringify(event)}\n`, { flag: "wx", mode: 0o600 }); renameSync(temporary, stateFile); }
        finally { rmSync(temporary, { force: true }); }
        this.#entries.push(event);
      }
    }
  }

  record(entry) {
    if (this.#writeFailed) throw new Error("Audit log unavailable after a write failure; restart and check the log before continuing");
    const normalized = normalize(structuredClone(entry), this.#entries.at(-1));
    if (this.stateFile) {
      try { mkdirSync(dirname(this.stateFile), { recursive: true }); this.append(this.stateFile, `${JSON.stringify(normalized)}\n`); }
      catch (error) { this.#writeFailed = true; throw error; }
    }
    this.#entries.push(normalized);
    return structuredClone(normalized);
  }

  list(filter = {}) {
    return structuredClone(this.#entries.filter((entry) =>
      Object.entries(filter).every(([key, value]) => entry[key] === value),
    ));
  }

  integrity() {
    if (this.#writeFailed) return "unavailable";
    if (!this.#integrity || !checkAuditChain(this.#entries)) return "inconsistent";
    if (!this.stateFile) return "consistent";
    let raw;
    try { raw = readFileSync(this.stateFile, "utf8"); }
    catch (error) { return error.code === "ENOENT" && !this.#entries.length ? "consistent" : error.code === "ENOENT" ? "inconsistent" : "unavailable"; }
    if (raw && !raw.endsWith("\n")) return "inconsistent";
    try {
      const diskEntries = raw.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
      return checkAuditChain(diskEntries) && JSON.stringify(diskEntries) === JSON.stringify(this.#entries) ? "consistent" : "inconsistent";
    } catch { return "inconsistent"; }
  }
}
