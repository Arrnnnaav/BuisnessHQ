import { createStorageFactory } from "../storage/index.mjs";

const factory = createStorageFactory();

const RISK_ORDER = { low: 0, medium: 1, high: 2, critical: 3 };
const HARD_DENIED_CAPABILITIES = new Set(["wordpress.production.publish", "wordpress.page.delete"]);

export class PolicyEngine {
  constructor({ approvalRisk = "high" } = {}) {
    this.store = factory.createStore({
      stateFile: null, // Stateless policy engine
      deserialize: (raw) => raw,
      serialize: (state) => state,
      initialState: { approvalRisk: "high" },
    });
    this.approvalRisk = approvalRisk;
  }

  async load() {
    const state = await this.store.load();
    this.approvalRisk = state.approvalRisk ?? "high";
  }

  async save() {
    await this.store.save();
  }

  evaluate(action) {
    const risk = action.risk ?? "high";
    if (HARD_DENIED_CAPABILITIES.has(action.capability)) {
      return { allowed: false, requiresApproval: false, risk: "critical", reason: `Capability '${action.capability}' is hard-disabled` };
    }
    const requiresApproval = RISK_ORDER[risk] >= RISK_ORDER[this.approvalRisk];
    return {
      allowed: action.allowed !== false,
      requiresApproval,
      risk,
      reason: requiresApproval
        ? `Risk level '${risk}' requires owner approval`
        : "Action is within the automatic execution threshold",
    };
  }
}

export { HARD_DENIED_CAPABILITIES };