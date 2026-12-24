import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm, stat, statfs } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// One pinned, fingerprint-checked model download. Files stream to disk, because the text
// model is larger than the server could hold in memory, and an interrupted one continues.
export class ModelStore {
  constructor({ root, fetchImpl = fetch, model }) {
    this.model = model;
    this.root = resolve(root);
    this.dir = resolve(this.root, ...model.id.split("/"));
    this.fetch = fetchImpl;
    this.pulling = null;
    this.abort = null;
    this.progress = { bytes: 0, total: model.files.reduce((sum, [, size]) => sum + size, 0) };
    this.error = null;
  }

  async #present([name, size]) {
    try { return (await stat(resolve(this.dir, name))).size === size; } catch { return false; }
  }

  async status() {
    const installed = (await Promise.all(this.model.files.map((file) => this.#present(file)))).every(Boolean);
    return { model: this.model.id, installed, downloading: Boolean(this.pulling), progress: this.progress, totalBytes: this.progress.total, error: this.error };
  }

  // Starts (or joins) one download. Files already present at the right size are kept, so
  // an interrupted pull resumes file by file.
  pull() {
    this.pulling ??= this.#download().then(
      () => { this.error = null; },
      (error) => { this.error = error.message; throw error; },
    ).finally(() => { this.pulling = null; });
    return this.pulling;
  }

  async #download() {
    this.abort = new AbortController();
    this.progress = { bytes: 0, total: this.progress.total };
    await mkdir(this.dir, { recursive: true });
    let missing = 0;
    for (const file of this.model.files) if (!await this.#present(file)) missing += file[1] - ((await stat(`${resolve(this.dir, file[0])}.part`).catch(() => null))?.size ?? 0);
    const disk = await statfs(this.dir);
    if (missing && disk.bavail * disk.bsize < missing + 500_000_000) throw new Error(`Not enough free disk space. Free up about ${Math.ceil((missing + 500_000_000) / 1e9)} GB and try again.`);
    for (const [name, size, sha256] of this.model.files) {
      if (await this.#present([name, size])) { this.progress.bytes += size; continue; }
      // Connections often drop during a long download: carry on for as long as each try gets further.
      for (const before = this.progress.bytes; ;) {
        const reached = this.progress.bytes;
        try { await this.#fetchFile(name, size, sha256, before); break; }
        catch (error) { if (error.final || this.abort.signal.aborted || this.progress.bytes <= reached) throw this.abort.signal.reason ?? error; }
      }
    }
  }

  async #fetchFile(name, size, sha256, before) {
    const target = resolve(this.dir, name); const part = `${target}.part`;
    await mkdir(dirname(target), { recursive: true });
    let hash = createHash("sha256");
    let have = (await stat(part).catch(() => null))?.size ?? 0;
    if (have > size) have = 0;
    if (have) for await (const chunk of createReadStream(part, { end: have - 1 })) hash.update(chunk);
    this.progress.bytes = Math.max(this.progress.bytes, before + have);
    if (have < size) {
      // A download may take hours on a slow line, so only silence ends it, not total time.
      const stalled = new AbortController(); let timer;
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => stalled.abort(new Error("The download stopped responding. Try again; it continues where it stopped.")), 60_000); };
      alive();
      try {
        const response = await this.fetch(`https://huggingface.co/${this.model.id}/resolve/${this.model.revision}/${name}`, { headers: have ? { range: `bytes=${have}-` } : {}, signal: AbortSignal.any([stalled.signal, this.abort.signal]) });
        if (!response.ok) throw new Error(`Model download failed (${response.status}). Check your internet connection and try again.`);
        if (have && response.status !== 206) { have = 0; hash = createHash("sha256"); }
        const file = await open(part, have ? "a" : "w");
        try {
          for await (const chunk of response.body) {
            alive(); have += chunk.length;
            if (have > size) break;
            hash.update(chunk); await file.appendFile(chunk);
            this.progress.bytes = before + have;
          }
        } finally { await file.close(); }
      } catch (error) {
        throw /fetch failed|terminated/.test(error.message) ? new Error("The internet connection was lost. Try again; the download continues where it stopped.", { cause: error }) : error;
      } finally { clearTimeout(timer); }
      if (have < size) throw new Error("The download stopped early. Try again; it continues where it stopped.");
    }
    if (have !== size || hash.digest("hex") !== sha256) {
      await rm(part, { force: true });
      throw Object.assign(new Error(`Model file ${name} did not match its expected fingerprint. Nothing was installed from it.`), { final: true });
    }
    await rename(part, target);
    this.progress.bytes = before + size;
  }

  // Also cancels a running download.
  async remove() {
    this.abort?.abort(new Error("Download cancelled."));
    await this.pulling?.catch(() => {});
    await rm(this.dir, { recursive: true, force: true }); this.progress.bytes = 0; this.error = null;
  }
}
