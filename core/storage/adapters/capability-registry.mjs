import { createStorageFactory } from "../storage/index.mjs";

const factory = createStorageFactory();

export class CapabilityRegistry {
  constructor() {
    this.store = factory.createStore({
      stateFile: null, // In-memory only for capability registry
      deserialize: (raw) => {
        const providers = new Map();
        for (const [id, providersList] of Object.entries(raw ?? {})) {
          providers.set(id, providersList);
        }
        return providers;
      },
      serialize: (providers) => {
        const obj = {};
        for (const [id, list] of providers.entries()) {
          obj[id] = list;
        }
        return obj;
      },
      initialState: new Map(),
    });
    this.providers = null;
  }

  async load() {
    this.providers = await this.store.load();
  }

  async save() {
    await this.store.save();
  }

  register(pluginId, capabilities, { priority = 0, privacy = "unknown", cost = "unknown" } = {}) {
    for (const capability of capabilities) {
      const id = typeof capability === "string" ? capability : capability.id;
      const providers = this.providers.get(id) ?? [];
      providers.push({ pluginId, priority, privacy, cost });
      providers.sort((a, b) => b.priority - a.priority);
      this.providers.set(id, providers);
    }
  }

  find(capability) {
    return [...(this.providers.get(capability) ?? [])];
  }

  list() {
    return [...this.providers.entries()].map(([id, providers]) => ({ id, providers }));
  }
}