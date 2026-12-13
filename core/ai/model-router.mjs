const PROFILES = {
  private: { preferred: ["ollama"], fallback: [] },
  balanced: { preferred: ["ollama", "gemini", "nvidia", "openrouter"], fallback: [] },
  quality: { preferred: ["gemini", "nvidia", "openrouter", "ollama"], fallback: [] },
  economical: { preferred: ["ollama", "openrouter", "nvidia", "gemini"], fallback: [] },
  openai: { preferred: ["openai"], fallback: [] },
};
export const LOCAL_MODEL = "qwen3:4b-instruct";

export class ModelRouter {
  constructor({ configured = () => false, cloudModel = "gemini-3.8-flash", nvidiaModel = "nvidia/nemotron-3-ultra", openrouterModel = "meta-llama/llama-3.1-8b-instruct:free", openaiModel = "gpt-5.4-mini" } = {}) {
    this.configured = configured;
    this.cloudModel = cloudModel;
    this.nvidiaModel = nvidiaModel;
    this.openrouterModel = openrouterModel;
    this.openaiModel = openaiModel;
  }
  select({ mode = "balanced", task = "reasoning", requiresPrivate = false } = {}) {
    const profile = PROFILES[requiresPrivate ? "private" : mode] ?? PROFILES.balanced;
    const candidates = [...profile.preferred, ...profile.fallback];
    const provider = candidates.find((candidate) => this.configured(candidate)) ?? (requiresPrivate ? "ollama" : candidates[0]);
    let model;
    if (provider === "ollama") model = LOCAL_MODEL;
    else if (provider === "nvidia") model = this.nvidiaModel;
    else if (provider === "openrouter") model = this.openrouterModel;
    else if (provider === "openai") model = this.openaiModel;
    else model = this.cloudModel;
    const fallbackProvider = provider === "ollama" && !requiresPrivate && mode !== "private" ? candidates.find((candidate) => candidate !== "ollama" && this.configured(candidate)) ?? null : null;
    return { provider, model, cloudModel: this.cloudModel, nvidiaModel: this.nvidiaModel, openrouterModel: this.openrouterModel, openaiModel: this.openaiModel, fallbackProvider, allowCloudFallback: Boolean(fallbackProvider), mode: requiresPrivate ? "private" : mode, task, ready: this.configured(provider), reason: this.configured(provider) ? "Configured provider selected by policy" : "Provider is selected but needs credentials or a local Ollama service" };
  }
}
