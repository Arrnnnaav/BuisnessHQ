import { createStorageFactory } from "../storage/index.mjs";

const factory = createStorageFactory();

const CORE = [
  { id: "home", title: "Home", icon: "⌂", route: "/home" },
  { id: "company-brain", title: "Company Brain", icon: "◈", route: "/company-brain" },
  { id: "needs-you", title: "Needs You", icon: "!", route: "/needs-you", badge: "approvals" },
  { id: "ask", title: "Ask BusinessOS", icon: "✦", route: "/ask" },
  { id: "business-profile", title: "Business Profile", icon: "◎", route: "/business-profile" },
  { id: "tasks", title: "Tasks", icon: "✓", route: "/tasks", badge: "tasksDue" },
];

const PLATFORM = [
  { id: "apps", title: "Apps & Features", icon: "✦", route: "/apps" },
  { id: "marketplace", title: "Marketplace", icon: "＋", route: "/marketplace" },
  { id: "connections", title: "AI & Connections", icon: "⚙", route: "/connections" },
  { id: "test-lab", title: "Test Lab", icon: "⌁", route: "/test-lab" },
  { id: "activity", title: "Activity", icon: "◷", route: "/activity" },
  { id: "settings", title: "Settings", icon: "⚙", route: "/settings" },
];

const VISIBLE_STATES = new Set(["enabled", "disabled", "installed", "configured"]);
const ACTIVE_STATES = new Set(["enabled"]);
const FALLBACK_ICON = "▦";
const CATEGORY_ICONS = { growth: "✦", business: "▦", intelligence: "◈", operations: "⚙" };

export class NavigationRegistry {
  constructor({ audit, eventBus, iconExists } = {}) {
    this.store = factory.createStore({
      stateFile: null, // In-memory, derived from plugin state
      deserialize: (raw) => new Map(Object.entries(raw ?? {})),
      serialize: (entries) => Object.fromEntries(entries),
      initialState: new Map(),
    });
    this.iconExists = iconExists;
    this.audit = audit;
    this.eventBus = eventBus;
    this.entries = null;
    this.sequence = 0;
  }

  async load() {
    this.entries = await this.store.load();
  }

  async save() {
    await this.store.save();
  }

  #icon(manifest, ui) {
    const declared = manifest.assets?.icon ?? ui.icon ?? null;
    const isPath = typeof declared === "string" && (declared.startsWith("/") || declared.startsWith("http"));
    if (!declared) return CATEGORY_ICONS[manifest.category] ?? FALLBACK_ICON;
    if (!isPath) return declared;
    if (this.iconExists?.(declared)) return declared;
    return CATEGORY_ICONS[manifest.category] ?? FALLBACK_ICON;
  }

  register(manifest, { state = "installed" } = {}) {
    if (!manifest?.id) throw new Error("Navigation registration requires a plugin id");
    if (CORE.some((item) => item.id === manifest.id) || PLATFORM.some((item) => item.id === manifest.id)) {
      throw new Error(`Plugin '${manifest.id}' may not claim a reserved navigation id`);
    }
    const ui = manifest.businessos?.ui ?? {};
    if (ui.navigationItem === false) return null;
    const existing = this.entries.get(manifest.id);
    const entry = {
      id: manifest.id,
      title: manifest.name ?? manifest.id,
      icon: this.#icon(manifest, ui),
      route: `/apps/${manifest.id}`,
      category: manifest.category ?? "uncategorized",
      version: manifest.version ?? null,
      state,
      order: existing?.order ?? (this.sequence += 1),
    };
    this.entries.set(manifest.id, entry);
    this.audit?.record({ action: "navigation.registered", pluginId: manifest.id, state });
    return entry;
  }

  unregister(id) {
    if (!this.entries.delete(id)) return false;
    this.audit?.record({ action: "navigation.unregistered", pluginId: id });
    return true;
  }

  setState(id, state) {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`Unknown navigation entry: ${id}`);
    entry.state = state;
    this.audit?.record({ action: "navigation.state_changed", pluginId: id, state });
    return entry;
  }

  show(id) { return this.setState(id, "enabled"); }
  hide(id) { return this.setState(id, "disabled"); }

  attach(eventBus = this.eventBus, pluginManager) {
    if (!eventBus) return this;
    eventBus.on("plugin.enabled", ({ pluginId }) => { if (this.entries.has(pluginId)) this.show(pluginId); });
    eventBus.on("plugin.disabled", ({ pluginId }) => { if (this.entries.has(pluginId)) this.hide(pluginId); });
    eventBus.on("plugin.uninstalled", ({ pluginId }) => this.unregister(pluginId));
    eventBus.on("plugin.installed", ({ pluginId }) => {
      const manifest = pluginManager?.manifestFor?.(pluginId);
      if (manifest) this.register(manifest, { state: "installed" });
    });
    return this;
  }

  growthApps({ includeHidden = true } = {}) {
    return [...this.entries.values()]
      .filter((entry) => (includeHidden ? VISIBLE_STATES : ACTIVE_STATES).has(entry.state))
      .sort((left, right) => left.order - right.order)
      .map((entry) => ({ ...entry, active: ACTIVE_STATES.has(entry.state) }));
  }

  tree(options = {}) {
    return { core: [...CORE], plugins: this.growthApps(options), platform: [...PLATFORM] };
  }

  routeFor(id) {
    return this.entries.get(id)?.route ?? CORE.concat(PLATFORM).find((item) => item.id === id)?.route ?? null;
  }
}

export { CORE as CORE_NAVIGATION, PLATFORM as PLATFORM_NAVIGATION };