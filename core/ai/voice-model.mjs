import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, statfs } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";

// Free, offline speech-to-text for the voice assistant. The server downloads one pinned
// Whisper model once; the browser runs it locally (transformers.js) from this server, so
// audio never leaves the computer and no paid key is needed. Every file is pinned to a
// revision and checked against its SHA-256 before it is used.
export const VOICE_MODEL = {
  id: "onnx-community/whisper-base",
  revision: "27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c",
  files: [
    ["config.json", 2243, "f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b"],
    ["generation_config.json", 3832, "61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0"],
    ["preprocessor_config.json", 339, "a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d"],
    ["tokenizer.json", 2480466, "27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566"],
    ["tokenizer_config.json", 282682, "2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573"],
    ["onnx/encoder_model_quantized.onnx", 23201314, "5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46"],
    ["onnx/decoder_model_merged_quantized.onnx", 53693315, "fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b"],
  ],
};

// One pinned, fingerprint-checked model download. Files stream to disk, because the text
// model is larger than the server could hold in memory, and an interrupted one continues.
export class VoiceModelStore {
  constructor({ root, fetchImpl = fetch, model = VOICE_MODEL } = {}) {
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
      await this.#fetchFile(name, size, sha256);
    }
  }

  async #fetchFile(name, size, sha256) {
    const target = resolve(this.dir, name); const part = `${target}.part`;
    await mkdir(dirname(target), { recursive: true });
    let hash = createHash("sha256");
    let have = (await stat(part).catch(() => null))?.size ?? 0;
    if (have > size) have = 0;
    if (have) for await (const chunk of createReadStream(part, { end: have - 1 })) hash.update(chunk);
    const before = this.progress.bytes;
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
      } finally { clearTimeout(timer); }
      if (have < size) throw new Error("The download stopped early. Try again; it continues where it stopped.");
    }
    if (have !== size || hash.digest("hex") !== sha256) {
      await rm(part, { force: true });
      throw new Error(`Model file ${name} did not match its expected fingerprint. Nothing was installed from it.`);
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

  // Read-only file access for the browser. Only listed files, only inside the model dir.
  async read(path) {
    const name = String(path ?? "");
    if (!this.model.files.some(([file]) => file === name)) return null;
    const file = resolve(this.dir, name);
    if (!file.startsWith(`${this.dir}${sep}`)) return null;
    try { return await readFile(file); } catch { return null; }
  }
}
