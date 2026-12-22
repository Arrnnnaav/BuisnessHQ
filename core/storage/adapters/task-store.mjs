import { randomUUID } from "node:crypto";
import { createStorageFactory } from "../storage/index.mjs";

const factory = createStorageFactory();

const STATUSES = new Set(["open", "done", "dismissed"]);

export class TaskStore {
  constructor({ stateFile } = {}) {
    this.store = factory.createStore({
      stateFile,
      deserialize: (raw) => {
        const tasks = new Map();
        for (const task of raw) {
          tasks.set(task.id, task);
        }
        return tasks;
      },
      serialize: (tasks) => [...tasks.values()],
      initialState: new Map(),
    });
    this.tasks = null;
  }

  async load() {
    this.tasks = await this.store.load();
    return this.list();
  }

  async save() {
    await this.store.save();
  }

  async create(tenantId, { title, detail = "", dueAt = null, source = "owner", pluginId = null } = {}) {
    const trimmed = String(title ?? "").trim();
    if (!trimmed) throw new Error("A task needs a title");
    const task = {
      id: randomUUID(), tenantId, title: trimmed, detail,
      dueAt: dueAt ?? null, status: "open",
      source, pluginId,
      createdAt: new Date().toISOString(), completedAt: null,
    };
    this.tasks.set(task.id, task);
    await this.save();
    return task;
  }

  async setStatus(tenantId, id, status) {
    if (!STATUSES.has(status)) throw new Error(`Unknown task status: ${status}`);
    const task = this.tasks.get(id);
    if (!task || task.tenantId !== tenantId) throw new Error("Task not found");
    task.status = status;
    task.completedAt = status === "done" ? new Date().toISOString() : null;
    await this.save();
    return task;
  }

  async remove(tenantId, id) {
    const task = this.tasks.get(id);
    if (!task || task.tenantId !== tenantId) throw new Error("Task not found");
    this.tasks.delete(id);
    await this.save();
    return { id };
  }

  list(tenantId, { status } = {}) {
    return [...this.tasks.values()]
      .filter((task) => !tenantId || task.tenantId === tenantId)
      .filter((task) => !status || task.status === status)
      .sort((left, right) => {
        if (left.dueAt && right.dueAt) return left.dueAt.localeCompare(right.dueAt);
        if (left.dueAt) return -1;
        if (right.dueAt) return 1;
        return left.createdAt.localeCompare(right.createdAt);
      });
  }

  dueCount(tenantId) {
    const now = new Date().toISOString();
    return this.list(tenantId, { status: "open" }).filter((task) => task.dueAt && task.dueAt <= now).length;
  }
}