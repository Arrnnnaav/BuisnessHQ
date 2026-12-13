import { createHash } from "node:crypto";
import { createStorageFactory } from "../storage/index.mjs";

const factory = createStorageFactory();

export class AuditLog {
  constructor({ stateFile } = {}) {
    this.store = factory.createStore({
      stateFile,
      deserialize: (raw) => raw,
      serialize: (entries) => entries,
      initialState: [],
    });
    this.entries = null;
  }

  async load() {
    this.entries = await this.store.load();
  }

  async save() {
    await this.store.save();
  }

  record(entry) {
    const normalized = {
      id: entry.id ?? crypto.randomUUID(),
      timestamp: entry.timestamp ?? new Date().toISOString(),
      ...entry,
    };
    normalized.previousHash = this.entries.at(-1)?.hash ?? null;
    normalized.hash = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
    this.entries.push(normalized);
    // For JSON adapter, we persist immediately via the store's save mechanism
    // For Postgres, this would be a direct INSERT
    this.store.save();
    return structuredClone(normalized);
  }

  list(filter = {}) {
    return this.entries.filter((entry) =>
      Object.entries(filter).every(([key, value]) => entry[key] === value),
    );
  }
}