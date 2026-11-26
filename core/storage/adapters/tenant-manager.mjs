import { createStorageFactory } from "../storage/index.mjs";
import { sanitizeHeartbeat } from "../../control-plane/telemetry-contract.mjs";

const factory = createStorageFactory();

export const PLANS = {
  free:    { name: "Free",    slots: 2 },
  starter: { name: "Starter", slots: 5 },
  growth:  { name: "Growth",  slots: 10 },
  pro:     { name: "Pro",     slots: Infinity },
};

const STALE_AFTER_MS = 48 * 60 * 60 * 1000;

export class TenantManager {
  constructor({ stateFile, clock = () => Date.now() } = {}) {
    this.store = factory.createStore({
      stateFile,
      deserialize: (raw) => {
        const tenants = new Map();
        for (const tenant of raw) tenants.set(tenant.tenantId, tenant);
        return tenants;
      },
      serialize: (tenants) => [...tenants.values()],
      initialState: new Map(),
    });
    this.clock = clock;
    this.tenants = null;
  }

  async load() {
    this.tenants = await this.store.load();
    return this;
  }

  async save() {
    await this.store.save();
  }

  async register({ tenantId, companyName, plan = "free", channel = "stable" }) {
    if (!tenantId) throw new Error("A tenant needs an id");
    if (!PLANS[plan]) throw new Error(`Unknown plan: ${plan}`);
    const existing = this.tenants.get(tenantId);
    const tenant = {
      tenantId,
      companyName: companyName ?? existing?.companyName ?? tenantId,
      plan, channel,
      entitlements: existing?.entitlements ?? [],
      users: existing?.users ?? [],
      assignments: existing?.assignments ?? [],
      featureFlags: existing?.featureFlags ?? {},
      coreVersion: existing?.coreVersion ?? null,
      plugins: existing?.plugins ?? [],
      healthState: existing?.healthState ?? "unknown",
      lastSeenAt: existing?.lastSeenAt ?? null,
      createdAt: existing?.createdAt ?? new Date(this.clock()).toISOString(),
    };
    this.tenants.set(tenantId, tenant);
    await this.save();
    return tenant;
  }

  async heartbeat(input) {
    const beat = sanitizeHeartbeat(input);
    const tenant = this.tenants.get(beat.tenantId) ?? await this.register({ tenantId: beat.tenantId, companyName: beat.companyName });
    Object.assign(tenant, {
      companyName: beat.companyName ?? tenant.companyName,
      coreVersion: beat.coreVersion ?? tenant.coreVersion,
      healthState: beat.healthState ?? tenant.healthState,
      plugins: beat.plugins,
      lastSeenAt: new Date(this.clock()).toISOString(),
    });
    await this.save();
    return tenant;
  }

  async setPlan(tenantId, plan) {
    if (!PLANS[plan]) throw new Error(`Unknown plan: ${plan}`);
    const tenant = this.#require(tenantId);
    tenant.plan = plan;
    await this.save();
    return tenant;
  }

  async setChannel(tenantId, channel) {
    const tenant = this.#require(tenantId);
    tenant.channel = channel;
    await this.save();
    return tenant;
  }

  async grant(tenantId, pluginId) {
    const tenant = this.#require(tenantId);
    if (!tenant.entitlements.includes(pluginId)) tenant.entitlements.push(pluginId);
    await this.save();
    return tenant;
  }

  async revoke(tenantId, pluginId) {
    const tenant = this.#require(tenantId);
    tenant.entitlements = tenant.entitlements.filter((item) => item !== pluginId);
    await this.save();
    return tenant;
  }

  async addUser(tenantId, userId, name = "") {
    if (!userId) throw new Error("A user needs an id");
    const tenant = this.#require(tenantId);
    if (!tenant.users.some((user) => user.userId === userId)) tenant.users.push({ userId, name });
    await this.save();
    return tenant;
  }

  async removeUser(tenantId, userId) {
    const tenant = this.#require(tenantId);
    tenant.users = tenant.users.filter((user) => user.userId !== userId);
    await this.save();
    return tenant;
  }

  async assignPlugin(tenantId, pluginId, userId = null) {
    const tenant = this.#require(tenantId);
    if (userId && !tenant.users.some((user) => user.userId === userId)) throw new Error(`Unknown user: ${userId}`);
    if (!tenant.assignments.some((a) => a.pluginId === pluginId && a.userId === userId)) {
      tenant.assignments.push({ pluginId, userId, assignedBy: "operator", assignedAt: new Date().toISOString() });
    }
    await this.save();
    return tenant;
  }

  async unassignPlugin(tenantId, pluginId, userId = null) {
    const tenant = this.#require(tenantId);
    tenant.assignments = tenant.assignments.filter((a) => !(a.pluginId === pluginId && (!userId || a.userId === userId)));
    await this.save();
    return tenant;
  }

  #require(tenantId) {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) throw new Error(`Unknown tenant: ${tenantId}`);
    return tenant;
  }

  get(tenantId) { return this.tenants.get(tenantId) ?? null; }

  slots(tenantId) {
    const tenant = this.#require(tenantId);
    const limit = PLANS[tenant.plan].slots;
    const used = tenant.plugins.length;
    return { plan: tenant.plan, limit, used, remaining: limit === Infinity ? Infinity : Math.max(0, limit - used), overLimit: used > limit };
  }

  health(tenantId) {
    const tenant = this.#require(tenantId);
    if (!tenant.lastSeenAt) return { state: "unknown", reason: "This installation has never checked in." };
    const age = this.clock() - Date.parse(tenant.lastSeenAt);
    if (age > STALE_AFTER_MS) return { state: "unknown", reason: `Last seen ${Math.round(age / 3600000)} hours ago.` };
    return { state: tenant.healthState, reason: null };
  }

  list() { return [...this.tenants.values()]; }

  overview() {
    const tenants = this.list();
    const states = tenants.map((t) => this.health(t.tenantId).state);
    return {
      companies: tenants.length,
      installations: tenants.filter((t) => t.lastSeenAt).length,
      healthy: states.filter((s) => s === "healthy").length,
      needsAttention: states.filter((s) => s === "attention" || s === "failed").length,
      unknown: states.filter((s) => s === "unknown").length,
      pluginInstalls: tenants.reduce((total, t) => total + t.plugins.length, 0),
      byPlan: Object.fromEntries(Object.keys(PLANS).map((plan) => [plan, tenants.filter((t) => t.plan === plan).length])),
    };
  }
}