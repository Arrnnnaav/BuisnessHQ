import { resolve } from "node:path";
import { VoiceModelStore } from "./voice-model.mjs";

// The models were chosen by test: docs/AI_MODELS.md has the scores.
// Pinned like the voice model: exact revision, size and SHA-256.
export const TEXT_MODEL = {
  id: "unsloth/Qwen3.5-4B-GGUF", name: "Qwen3.5 4B", revision: "e87f176479d0855a907a41277aca2f8ee7a09523",
  files: [["Qwen3.5-4B-Q4_K_M.gguf", 2740937888, "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"]],
};
export const SEARCH_MODEL = {
  id: "ggml-org/embeddinggemma-300M-GGUF", name: "EmbeddingGemma 300M", revision: "0f741b5a6585bd53aeb15cd1372c56f2a0f65e12",
  files: [["embeddinggemma-300M-Q8_0.gguf", 333590944, "b5ce9d77a3fc4b3b39ccb5643c36777911cc4eb46a66962eadfa3f5f60490d63"]],
};

// Joins the bundled engine with its two downloaded models.
export class BuiltInAi {
  constructor({ engine, root, fetchImpl = fetch, models = { text: TEXT_MODEL, search: SEARCH_MODEL } }) {
    this.engine = engine;
    this.stores = Object.fromEntries(Object.entries(models).map(([name, model]) => [name, new VoiceModelStore({ root: resolve(root, name), fetchImpl, model })]));
    this.pulling = null;
  }

  async has(name) { return this.engine.available && (await this.stores[name].status()).installed; }
  #file(name) { const { dir, model } = this.stores[name]; return resolve(dir, model.files[0][0]); }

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
    await this.engine.stop();
    // Text first: cancelling it also ends the queue before the search model starts.
    await this.stores.text.remove(); await this.pulling?.catch(() => {}); await this.stores.search.remove();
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
