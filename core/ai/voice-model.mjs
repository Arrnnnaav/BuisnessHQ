import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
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

export class VoiceModelStore {
  constructor({ root, fetchImpl = fetch, model = VOICE_MODEL } = {}) {
    this.model = model;
    this.root = resolve(root);
    this.dir = resolve(this.root, ...model.id.split("/"));
    this.fetch = fetchImpl;
    this.pulling = null;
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
    this.progress = { bytes: 0, total: this.progress.total };
    for (const [name, size, sha256] of this.model.files) {
      const target = resolve(this.dir, name);
      if (await this.#present([name, size])) { this.progress.bytes += size; continue; }
      const response = await this.fetch(`https://huggingface.co/${this.model.id}/resolve/${this.model.revision}/${name}`, { signal: AbortSignal.timeout(15 * 60 * 1000) });
      if (!response.ok) throw new Error(`Voice model download failed (${response.status}). Check your internet connection and try again.`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length !== size || createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error(`Voice model file ${name} did not match its expected fingerprint. Nothing was installed from it.`);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(`${target}.part`, bytes);
      await rename(`${target}.part`, target);
      this.progress.bytes += size;
    }
  }

  async remove() { await rm(this.dir, { recursive: true, force: true }); this.progress.bytes = 0; }

  // Read-only file access for the browser. Only listed files, only inside the model dir.
  async read(path) {
    const name = String(path ?? "");
    if (!this.model.files.some(([file]) => file === name)) return null;
    const file = resolve(this.dir, name);
    if (!file.startsWith(`${this.dir}${sep}`)) return null;
    try { return await readFile(file); } catch { return null; }
  }
}
