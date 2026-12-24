const DEFAULT_OLLAMA_URL = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";
const NVIDIA_API_URL = process.env.NVIDIA_API_URL ?? "https://integrate.api.nvidia.com/v1";
const OPENROUTER_API_URL = process.env.OPENROUTER_API_URL ?? "https://openrouter.ai/api/v1";

export class AiRuntime {
  constructor({ ollamaUrl = DEFAULT_OLLAMA_URL, fetchImpl = fetch, builtIn = null } = {}) { this.ollamaUrl = ollamaUrl.replace(/\/$/, ""); this.fetch = fetchImpl; this.builtIn = builtIn; }

  // "ollama" is the route name for everything on this computer: the built-in engine when its
  // model is downloaded, otherwise an Ollama the owner already runs.
  async status() { const [ollama, builtIn] = await Promise.all([this.#ollamaStatus(), this.builtIn?.status() ?? { supported: false, ready: false }]); return { ollama, builtIn }; }

  async #ollamaStatus() {
    try {
      const response = await this.fetch(`${this.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
      const data = await response.json();
      return { available: true, models: (data.models ?? []).map((model) => ({ name: model.name, size: model.size, modifiedAt: model.modified_at })) };
    } catch (error) { return { available: false, models: [], error: error.message }; }
  }

  async pullModel(model) {
    if (!/^[a-zA-Z0-9._:-]+$/.test(model)) throw new Error("Invalid Ollama model name");
    const response = await this.fetch(`${this.ollamaUrl}/api/pull`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, stream: false }), signal: AbortSignal.timeout(30 * 60 * 1000) });
    if (!response.ok) throw new Error(`Ollama pull failed: ${response.status} ${await response.text()}`);
    return response.json();
  }

  async embed(input, model = "embeddinggemma") {
    if (await this.builtIn?.has("search")) return this.builtIn.embed(Array.isArray(input) ? input : [input]);
    const response = await this.fetch(`${this.ollamaUrl}/api/embed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, input: Array.isArray(input) ? input : [input] }), signal: AbortSignal.timeout(5 * 60 * 1000) });
    if (!response.ok) throw new Error(`Ollama embedding failed: ${response.status} ${await response.text()}`);
    const data = await response.json(); return data.embeddings ?? [];
  }

  // Speech to text for the voice assistant. Local Ollama has no speech model, so this needs
  // a connected cloud key; the caller decides whether audio may leave the computer at all.
  async transcribe({ credentials = {}, audio, mimeType = "audio/webm", geminiModel = "gemini-3.8-flash" }) {
    if (typeof audio !== "string" || !audio || !/^audio\/[a-z0-9.+-]+(;.*)?$/i.test(mimeType)) throw new Error("Recorded audio is required");
    const bytes = Buffer.from(audio, "base64");
    if (bytes.length > 2_500_000) throw new Error("Recording is too long — keep it under a minute");
    if (credentials.openai) {
      const form = new FormData();
      form.append("model", "whisper-1");
      form.append("file", new Blob([bytes], { type: mimeType }), `speech.${mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "mp4" : "webm"}`);
      const response = await this.fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${credentials.openai}` }, body: form, signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`Transcription failed: ${response.status}`);
      return { provider: "openai", text: String((await response.json()).text ?? "").trim() };
    }
    if (credentials.gemini) {
      const response = await this.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": credentials.gemini }, body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Transcribe this speech exactly. Reply with the words only." }, { inline_data: { mime_type: mimeType.split(";")[0], data: audio } }] }] }), signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`Transcription failed: ${response.status}`);
      const data = await response.json();
      return { provider: "gemini", text: (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("").trim() };
    }
    throw new Error("Voice typing needs an OpenAI or Gemini key in AI & Connections. You can still type.");
  }

  #unreachable(error) {
    const network = /fetch failed|ECONNREFUSED|ENOTFOUND|timeout|aborted/i.test(error?.message ?? "")
      || /ECONNREFUSED|ENOTFOUND/.test(error?.cause?.code ?? "");
    if (!network) return error;
    return new Error("No AI is available yet. Set one up under AI & Connections — either download the free AI or add a provider key.");
  }

  async generate({ route, apiKey, credentials, messages, structured = false, temperature = 0.2 }) {
    const started = Date.now();
    const providerKey = credentials ? credentials[route.provider] : apiKey;
    if (route.provider === "ollama") {
      try {
        if (await this.builtIn?.has("text")) return { ...await this.builtIn.generate({ messages, structured, temperature }), provider: "built-in", fallback: false, durationMs: Date.now() - started };
        const response = await this.fetch(`${this.ollamaUrl}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "qwen3:4b-instruct", messages, stream: false, format: structured ? "json" : undefined, options: { temperature, num_ctx: 4096 } }), signal: AbortSignal.timeout(5 * 60 * 1000) });
        if (!response.ok) throw new Error(`Ollama generation failed: ${response.status} ${await response.text()}`);
        const data = await response.json();
        return { provider: "ollama", model: "qwen3:4b-instruct", fallback: false, text: data.message?.content ?? "", usage: { inputTokens: data.prompt_eval_count ?? 0, outputTokens: data.eval_count ?? 0 }, durationMs: Date.now() - started };
      } catch (error) {
        const fallback = route.fallbackProvider;
        if (!route.allowCloudFallback || !["gemini", "nvidia", "openrouter", "openai"].includes(fallback) || !credentials?.[fallback]) throw this.#unreachable(error);
        const model = fallback === "gemini" ? route.cloudModel : route[`${fallback}Model`];
        const result = await this.generate({ route: { provider: fallback, model }, credentials, messages, structured, temperature });
        return { ...result, fallback: true, fallbackFrom: `ollama:${route.model}` };
      }
    }
    if (route.provider === "gemini") {
      if (!providerKey) throw new Error("Add the Gemini API key in AI & Connections or use local Ollama mode");
      const system = messages.find((message) => message.role === "system")?.content;
      const contents = messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role === "assistant" ? "model" : "user", parts: [{ text: message.content }] }));
      const response = await this.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(route.model)}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": providerKey }, body: JSON.stringify({ system_instruction: system ? { parts: [{ text: system }] } : undefined, contents, generationConfig: { responseMimeType: structured ? "application/json" : "text/plain" } }), signal: AbortSignal.timeout(5 * 60 * 1000) });
      if (!response.ok) throw new Error(`Gemini generation failed: ${response.status} ${await response.text()}`);
      const data = await response.json(); const usage = data.usageMetadata ?? {};
      return { provider: "gemini", model: route.model, text: data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "", usage: { inputTokens: usage.promptTokenCount ?? 0, outputTokens: usage.candidatesTokenCount ?? 0 }, durationMs: Date.now() - started };
    }
    if (route.provider === "nvidia") {
      if (!providerKey) throw new Error("Add the NVIDIA API key in AI & Connections or use local Ollama mode");
      const system = messages.find((message) => message.role === "system")?.content;
      const openaiMessages = messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role, content: message.content }));
      if (system) openaiMessages.unshift({ role: "system", content: system });
      const response = await this.fetch(`${NVIDIA_API_URL}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", "authorization": `Bearer ${providerKey}` }, body: JSON.stringify({ model: route.model, messages: openaiMessages, temperature, max_tokens: 4096, response_format: structured ? { type: "json_object" } : undefined }), signal: AbortSignal.timeout(5 * 60 * 1000) });
      if (!response.ok) throw new Error(`NVIDIA generation failed: ${response.status} ${await response.text()}`);
      const data = await response.json(); const usage = data.usage ?? {};
      return { provider: "nvidia", model: route.model, text: data.choices?.[0]?.message?.content ?? "", usage: { inputTokens: usage.prompt_tokens ?? 0, outputTokens: usage.completion_tokens ?? 0 }, durationMs: Date.now() - started };
    }
    if (route.provider === "openrouter") {
      if (!providerKey) throw new Error("Add the OpenRouter API key in AI & Connections or use local Ollama mode");
      const system = messages.find((message) => message.role === "system")?.content;
      const openaiMessages = messages.filter((message) => message.role !== "system").map((message) => ({ role: message.role, content: message.content }));
      if (system) openaiMessages.unshift({ role: "system", content: system });
      const response = await this.fetch(`${OPENROUTER_API_URL}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", "authorization": `Bearer ${providerKey}`, "HTTP-Referer": "https://businessos.local", "X-Title": "BusinessOS" }, body: JSON.stringify({ model: route.model, messages: openaiMessages, temperature, max_tokens: 4096, response_format: structured ? { type: "json_object" } : undefined }), signal: AbortSignal.timeout(5 * 60 * 1000) });
      if (!response.ok) throw new Error(`OpenRouter generation failed: ${response.status} ${await response.text()}`);
      const data = await response.json(); const usage = data.usage ?? {};
      return { provider: "openrouter", model: route.model, text: data.choices?.[0]?.message?.content ?? "", usage: { inputTokens: usage.prompt_tokens ?? 0, outputTokens: usage.completion_tokens ?? 0 }, durationMs: Date.now() - started };
    }
    if (route.provider === "openai") {
      if (!providerKey) throw new Error("Add your OpenAI API key in AI & Connections");
      const response = await this.fetch("https://api.openai.com/v1/responses", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${providerKey}` }, body: JSON.stringify({ model: route.model, input: messages.map(({ role, content }) => ({ role, content })), store: false, text: structured ? { format: { type: "json_object" } } : undefined }), signal: AbortSignal.timeout(5 * 60 * 1000) });
      if (!response.ok) throw new Error(`OpenAI request failed: ${response.status}`);
      const data = await response.json(); const usage = data.usage ?? {};
      const output = data.output?.filter((item) => item.type === "message").flatMap((item) => item.content ?? []).filter((part) => part.type === "output_text").map((part) => part.text).join("") ?? "";
      if (data.status !== "completed" || !output) throw new Error("OpenAI returned no completed text response");
      return { provider: "openai", model: route.model, text: output, usage: { inputTokens: usage.input_tokens ?? 0, outputTokens: usage.output_tokens ?? 0 }, durationMs: Date.now() - started };
    }
    throw new Error(`Unsupported AI provider: ${route.provider}`);
  }
}
