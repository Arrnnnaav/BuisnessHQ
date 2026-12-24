import { resolve } from "node:path";
import { ModelStore } from "./model-store.mjs";

// The models were chosen by test: docs/AI_MODELS.md has the scores.
// Each file is pinned to an exact revision, size and SHA-256.
export const TEXT_MODEL = {
  id: "unsloth/Qwen3.5-4B-GGUF", name: "Qwen3.5 4B", revision: "e87f176479d0855a907a41277aca2f8ee7a09523",
  files: [["Qwen3.5-4B-Q4_K_M.gguf", 2740937888, "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"]],
};
export const SEARCH_MODEL = {
  id: "ggml-org/embeddinggemma-300M-GGUF", name: "EmbeddingGemma 300M", revision: "0f741b5a6585bd53aeb15cd1372c56f2a0f65e12",
  files: [["embeddinggemma-300M-Q8_0.gguf", 333590944, "b5ce9d77a3fc4b3b39ccb5643c36777911cc4eb46a66962eadfa3f5f60490d63"]],
};

// Hears English, Hindi and a mix of both without being told which.
export const VOICE_MODEL = {
  id: "ggml-org/Qwen3-ASR-0.6B-GGUF", name: "Qwen3-ASR 0.6B", revision: "b98bf4381df3b400b929dcaff0dc83b6dafe221b",
  files: [
    ["Qwen3-ASR-0.6B-Q8_0.gguf", 804749536, "05c9e10cecb37f6fc0cac0e786195dba82f12c15021f0b8a09473dbf3b6f090d"],
    ["mmproj-Qwen3-ASR-0.6B-Q8_0.gguf", 214392544, "3b5e371a03e7d14bc1b5a66f38ff3c5eec3a99b3f96deb72b3814da9adafb16d"],
  ],
};

// Joins the bundled engine with its downloaded models. Voice is optional and separate.
export class BuiltInAi {
  constructor({ engine, root, fetchImpl = fetch, models = { text: TEXT_MODEL, search: SEARCH_MODEL, voice: VOICE_MODEL } }) {
    this.engine = engine;
    this.stores = Object.fromEntries(Object.entries(models).map(([name, model]) => [name, new ModelStore({ root: resolve(root, name), fetchImpl, model })]));
    this.pulling = null;
  }

  async has(name) { return this.engine.available && (await this.stores[name].status()).installed; }
  #file(name, index = 0) { const { dir, model } = this.stores[name]; return resolve(dir, model.files[index][0]); }

  async status() {
    const { text, search } = Object.fromEntries(await Promise.all(Object.entries(this.stores).map(async ([name, store]) => [name, await store.status()])));
    return {
      supported: this.engine.available, ready: this.engine.available && text.installed, installed: text.installed && search.installed,
      downloading: Boolean(this.pulling), error: text.error ?? search.error, totalBytes: text.totalBytes + search.totalBytes,
      bytes: [text, search].reduce((sum, item) => sum + (item.installed ? item.totalBytes : item.progress.bytes), 0),
      model: this.stores.text.model.name,
    };
  }

  pull() {
    this.pulling ??= (async () => { await this.stores.text.pull(); await this.stores.search.pull(); })().finally(() => { this.pulling = null; });
    return this.pulling;
  }

  async remove() {
    await Promise.all([this.engine.stop(this.#file("text")), this.engine.stop(this.#file("search"))]);
    // Text first: cancelling it also ends the queue before the search model starts.
    await this.stores.text.remove(); await this.pulling?.catch(() => {}); await this.stores.search.remove();
  }

  async removeVoice() { await this.engine.stop(this.#file("voice")); await this.stores.voice.remove(); }

  // `audio` is a base64 WAV recording. On the processor, like search: about a second per sentence.
  async transcribe(audio) {
    const data = await this.engine.request(this.#file("voice"), ["--mmproj", this.#file("voice", 1), "-c", "4096", "--device", "none"], "/v1/chat/completions", {
      messages: [{ role: "user", content: [{ type: "input_audio", input_audio: { data: audio, format: "wav" } }] }], temperature: 0, max_tokens: 400,
    });
    return String(data.choices?.[0]?.message?.content ?? "").trim();
  }

  async generate({ messages, structured = false, temperature = 0.2 }) {
    // Qwen's chat format refuses a conversation with instructions but no question.
    if (!messages.some((message) => message.role === "user")) messages = messages.map((message, index) => index === messages.length - 1 ? { ...message, role: "user" } : message);
    const data = await this.engine.request(this.#file("text"), ["-c", "8192", "--jinja"], "/v1/chat/completions", {
      messages, temperature, max_tokens: 2048, chat_template_kwargs: { enable_thinking: false }, ...(structured ? { response_format: { type: "json_object" } } : {}),
    });
    return { model: this.stores.text.model.name, text: data.choices?.[0]?.message?.content ?? "", usage: { inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 } };
  }

  // On the processor: it is quick enough and leaves graphics memory to the text model.
  async embed(input) {
    const data = await this.engine.request(this.#file("search"), ["--embeddings", "-c", "2048", "-b", "2048", "-ub", "2048", "--device", "none"], "/v1/embeddings", { input: input.map((text) => String(text).slice(0, 4000)) });
    return data.data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
  }
}
