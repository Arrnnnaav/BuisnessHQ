import { createStorageFactory } from "../storage/index.mjs";
import { resolve } from "node:path";

const factory = createStorageFactory();

const cosine = (left, right) => {
  let dot = 0, leftMagnitude = 0, rightMagnitude = 0;
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    dot += left[i] * right[i];
    leftMagnitude += left[i] ** 2;
    rightMagnitude += right[i] ** 2;
  }
  return leftMagnitude && rightMagnitude ? dot / Math.sqrt(leftMagnitude * rightMagnitude) : 0;
};

export class SemanticIndex {
  constructor({ stateFile, embed } = {}) {
    this.store = factory.createStore({
      stateFile,
      deserialize: (raw) => {
        const documents = new Map();
        for (const document of raw.documents ?? []) documents.set(document.id, document);
        return documents;
      },
      serialize: (documents) => ({ documents: [...documents.values()] }),
      initialState: new Map(),
    });
    this.embed = embed;
    this.documents = null;
  }

  async load() {
    this.documents = await this.store.load();
    return this.list();
  }

  async save() {
    await this.store.save();
  }

  async upsert(records) {
    const normalized = records.filter((r) => r?.id && r?.text);
    if (!normalized.length) return [];
    const embeddings = await this.embed(normalized.map((r) => r.text));
    const timestamp = new Date().toISOString();
    normalized.forEach((record, index) => {
      this.documents.set(record.id, { ...record, embedding: embeddings[index], updatedAt: timestamp });
    });
    await this.save();
    return normalized.map((r) => r.id);
  }

  async search(query, { limit = 8, type } = {}) {
    if (!query || !this.documents.size) return [];
    const [embedding] = await this.embed([query]);
    return this.list()
      .filter((d) => !type || d.type === type)
      .map((d) => ({ ...d, score: cosine(embedding, d.embedding) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ embedding: _embedding, ...document }) => document);
  }

  async remove(id) {
    const removed = this.documents.delete(id);
    if (removed) await this.save();
    return removed;
  }

  list() {
    return [...this.documents.values()];
  }
}

export class SemanticIndexRegistry {
  constructor({ dataRoot, embed } = {}) {
    this.dataRoot = dataRoot;
    this.embed = embed;
    this.indexes = new Map();
  }

  async get(tenantId) {
    if (!/^[a-zA-Z0-9-]+$/.test(tenantId)) throw new Error("Invalid tenant identifier");
    if (!this.indexes.has(tenantId)) {
      const stateFile = resolve(this.dataRoot, tenantId, "semantic-index.json");
      const index = new SemanticIndex({ stateFile, embed: this.embed });
      await index.load();
      this.indexes.set(tenantId, index);
    }
    return this.indexes.get(tenantId);
  }
}