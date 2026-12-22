import { createStorageFactory } from "../storage/index.mjs";

const factory = createStorageFactory();

export class AgentPlanStore {
  constructor({ stateFile } = {}) {
    this.store = factory.createStore({
      stateFile,
      deserialize: (raw) => {
        const plans = new Map();
        for (const plan of raw) {
          plans.set(plan.id, plan);
        }
        return plans;
      },
      serialize: (plans) => [...plans.values()],
      initialState: new Map(),
    });
    this.plans = null;
  }

  async load() {
    this.plans = await this.store.load();
    return this;
  }

  async save() {
    await this.store.save();
  }

  async create(plan) {
    this.plans.set(plan.id, plan);
    await this.save();
    return plan;
  }

  async decide(tenantId, id, status, { comment = "" } = {}) {
    const plan = this.get(tenantId, id);
    if (!plan) throw new Error("Agent plan not found");
    if (plan.status !== "proposed") throw new Error("Agent plan is already decided");
    if (!["approved", "rejected"].includes(status)) throw new Error("Unknown agent plan decision");
    plan.status = status;
    plan.comment = comment;
    plan.decidedAt = new Date().toISOString();
    await this.save();
    return plan;
  }

  get(tenantId, id) {
    const plan = this.plans.get(id);
    return plan?.tenantId === tenantId ? plan : null;
  }

  list(tenantId) {
    return [...this.plans.values()]
      .filter((plan) => !tenantId || plan.tenantId === tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}