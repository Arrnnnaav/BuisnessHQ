import { randomUUID } from "node:crypto";
import { createStorageFactory } from "../storage/index.mjs";

const factory = createStorageFactory();

export class ReviewQueue {
  constructor({ stateFile } = {}) {
    this.store = factory.createStore({
      stateFile,
      deserialize: (raw) => {
        const records = new Map();
        for (const record of raw) records.set(record.id, record);
        return records;
      },
      serialize: (records) => [...records.values()],
      initialState: new Map(),
    });
    this.records = null;
  }

  async load() {
    this.records = await this.store.load();
    return this;
  }

  async save() {
    await this.store.save();
  }

  async submit(inspection, { requestedBy = "operator" } = {}) {
    if (!inspection?.pluginId || !inspection?.version) throw new Error("A valid inspection is required");
    const record = {
      id: randomUUID(),
      pluginId: inspection.pluginId,
      version: inspection.version,
      requestedBy,
      status: "pending",
      inspection,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.records.set(record.id, record);
    await this.save();
    return record;
  }

  async decide(id, { decision, approvedBy, notes = "" } = {}) {
    const record = this.records.get(id);
    if (!record) throw new Error("Review not found");
    if (!["approved", "rejected"].includes(decision)) throw new Error("Review decision must be approved or rejected");
    if (!approvedBy) throw new Error("A named reviewer is required");
    record.status = decision;
    record.approvedBy = approvedBy;
    record.notes = notes;
    record.updatedAt = new Date().toISOString();
    await this.save();
    return record;
  }

  get(id) { return this.records.get(id) ?? null; }

  list({ status } = {}) {
    return [...this.records.values()]
      .filter((r) => !status || r.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}