import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";
import { addColumn, addRow, createWorkbook, importTables, mergeCells, updateCell, workbookImportReviewToken } from "./catalog-workbook.mjs";
import { industryPackDefaults } from "../industry-packs.mjs";

const emptyProfile = (owner) => ({ ownerId: owner.id, businessName: "", legalName: "", industry: "", description: "", website: "", email: owner.email, phone: "", whatsapp: "", address: "", city: "", state: "", country: "", postalCode: "", timezone: "", currency: "", environment: "development", externalWritesEnabled: false, aiMode: "balanced", localModel: "qwen3:4b-instruct", serviceAreas: [], hours: {}, brandVoice: { tone: "professional and helpful", do: [], avoid: [] }, goals: [], approvalPolicy: { autonomous: ["research", "draft", "audit"], approvalRequired: ["publish", "price-change", "financial", "negative-review"], ownerOnly: ["legal", "credentials", "brand-voice"] }, integrations: {} });
const currencyCode = (value) => {
  if (typeof value !== "string" || !/^[A-Za-z]{3}$/.test(value)) throw new Error("Choose a three-letter currency code");
  const code = value.toUpperCase();
  try { new Intl.NumberFormat("en", { style: "currency", currency: code }); }
  catch { throw new Error("Choose a valid currency code"); }
  return code;
};

export class TenantStore {
  #pending = Promise.resolve();
  constructor({ stateFile } = {}) { this.stateFile = stateFile; this.tenants = new Map(); }
  async load() {
    if (!this.stateFile) return;
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (!Array.isArray(state.tenants)) throw new Error("Invalid tenant state");
      const records = new Map();
      for (const tenant of state.tenants) {
        if (!tenant || typeof tenant.ownerId !== "string" || !tenant.ownerId || records.has(tenant.ownerId) || !tenant.profile || !Array.isArray(tenant.catalog)) throw new Error("Invalid or duplicate tenant record");
        records.set(tenant.ownerId, tenant);
      }
      this.tenants = records;
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  async save() { if (this.stateFile) await writeJsonAtomically(this.stateFile, { tenants: [...this.tenants.values()] }); }
  #tenant(owner, records = this.tenants) {
    if (!owner || typeof owner.id !== "string" || !owner.id) throw new Error("An owner is required");
    const tenant = structuredClone(records.get(owner.id) ?? { ownerId: owner.id, profile: emptyProfile(owner), catalog: [], workbook: createWorkbook(), packages: [], pricingRuns: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    tenant.workbook ??= createWorkbook({ rows: tenant.catalog.map((item) => ({ cells: item })) }); tenant.packages ??= [];
    return tenant;
  }
  #update(owner, change) {
    const scopedOwner = structuredClone(owner); this.#tenant(scopedOwner);
    // shortcut: tenant transactions serialize one process, use database transactions before multiple writers.
    const pending = this.#pending.catch(() => {}).then(async () => {
      const records = structuredClone(this.tenants); const tenant = this.#tenant(scopedOwner, records);
      const result = change(tenant); tenant.updatedAt = new Date().toISOString(); records.set(scopedOwner.id, tenant);
      if (this.stateFile) await writeJsonAtomically(this.stateFile, { tenants: [...records.values()] });
      this.tenants = records; return structuredClone(result);
    }); this.#pending = pending; return pending;
  }
  async get(owner) { const tenant = this.#tenant(owner); return this.tenants.has(owner.id) ? tenant : this.#update(owner, (created) => created); }
  // Keep profile updates behind a short dependent write (such as quote approval).
  // The callback must not call this store: doing so would wait on itself.
  async withProfile(owner, useProfile) {
    const scopedOwner = structuredClone(owner); this.#tenant(scopedOwner);
    const pending = this.#pending.catch(() => {}).then(() => useProfile(this.#tenant(scopedOwner).profile));
    this.#pending = pending; return pending;
  }
  async updateProfile(owner, changes) {
    changes = structuredClone(changes);
    if (changes.currency != null && changes.currency !== "") changes.currency = currencyCode(changes.currency);
    if (changes.timezone != null && changes.timezone !== "") {
      if (typeof changes.timezone !== "string") throw new Error("Choose a valid time zone");
      try { new Intl.DateTimeFormat("en", { timeZone: changes.timezone }); }
      catch { throw new Error("Choose a valid time zone"); }
    }
    return this.#update(owner, (tenant) => {
      tenant.profile = { ...tenant.profile, ...changes, ownerId: tenant.ownerId, email: changes.email ?? tenant.profile.email ?? owner.email, brandVoice: { ...tenant.profile.brandVoice, ...(changes.brandVoice ?? {}) }, approvalPolicy: { ...tenant.profile.approvalPolicy, ...(changes.approvalPolicy ?? {}) } };
      return tenant.profile;
    });
  }
  async applyIndustryPack(owner, pack) {
    const scopedPack = structuredClone(pack);
    return this.#update(owner, (tenant) => {
      tenant.profile = { ...tenant.profile, ...industryPackDefaults(tenant.profile, scopedPack) };
      return tenant.profile;
    });
  }
  async importCatalog(owner, products) {
    products = structuredClone(products);
    return this.#update(owner, (tenant) => {
      const existing = new Map(tenant.catalog.map((product) => [product.sku, product])); const timestamp = new Date().toISOString();
      for (const input of products) {
        const sku = String(input.sku ?? input.id ?? input.name ?? "").trim();
        const name = String(input.name ?? input.product ?? "").trim();
        if (!sku || !name) continue;
        const price = numeric(input.price), cost = numeric(input.cost);
        const selectedCurrency = input.currency || tenant.profile.currency;
        if ((price != null || cost != null) && !selectedCurrency) throw new Error("Choose a business currency before importing priced items");
        const currency = selectedCurrency ? currencyCode(selectedCurrency) : "";
        existing.set(sku, { id: existing.get(sku)?.id ?? randomUUID(), sku, name, description: String(input.description ?? ""), category: String(input.category ?? "Uncategorized"), price, cost, currency, unit: String(input.unit ?? "item"), attributes: input.attributes ?? {}, active: input.active !== false, source: input.source ?? "catalog import", updatedAt: timestamp, createdAt: existing.get(sku)?.createdAt ?? timestamp });
      }
      tenant.catalog = [...existing.values()]; return tenant.catalog;
    });
  }
  async listCatalog(owner) { return (await this.get(owner)).catalog; }
  async getWorkbook(owner) { return (await this.get(owner)).workbook; }
  async updateWorkbook(owner, operation) {
    operation = structuredClone(operation);
    return this.#update(owner, (tenant) => {
    let workbook = tenant.workbook;
    if (operation.type === "add-column") workbook = addColumn(workbook, operation);
    else if (operation.type === "add-row") workbook = addRow(workbook, operation.cells);
    else if (operation.type === "update-cell") workbook = updateCell(workbook, operation.rowId, operation.columnId, operation.value);
    else if (operation.type === "merge-cells") workbook = mergeCells(workbook, operation.range);
    else throw new Error("Unknown catalog workbook operation");
    tenant.workbook = workbook; return workbook;
    });
  }
  async importWorkbook(owner, tables, { reviewToken, requireReview = false } = {}) {
    tables = structuredClone(tables);
    return this.#update(owner, (tenant) => {
      if (requireReview && (typeof reviewToken !== "string" || !reviewToken)) throw new Error("Review the import before applying it");
      if (requireReview && reviewToken !== workbookImportReviewToken(tenant.workbook, tables)) throw new Error("The catalog or file changed; review the import again");
      const result = importTables(tenant.workbook, tables); tenant.workbook = result.workbook; return result;
    });
  }
  async installPackage(owner, manifest) {
    manifest = structuredClone(manifest);
    if (!manifest?.type || !manifest.id || !manifest.version) throw new Error("A package manifest is required");
    return this.#update(owner, (tenant) => {
    const existing = tenant.packages.find((item) => item.type === manifest.type && item.id === manifest.id);
    if (existing) {
      if (existing.version === manifest.version) return existing;
      existing.history = [...(existing.history ?? []), { version: existing.version, updatedAt: new Date().toISOString() }];
      existing.version = manifest.version;
      existing.capabilities = manifest.capabilities ?? [];
      existing.updatedAt = new Date().toISOString();
      tenant.updatedAt = existing.updatedAt;
      return existing;
    }
    const record = { type: manifest.type, id: manifest.id, version: manifest.version, state: "enabled", installedAt: new Date().toISOString(), capabilities: manifest.capabilities ?? [] };
    tenant.packages.push(record); return record;
    });
  }
  async setPackageState(owner, type, id, state) {
    if (!["enabled", "disabled"].includes(state)) throw new Error("Unknown package state");
    return this.#update(owner, (tenant) => { const record = tenant.packages.find((item) => item.type === type && item.id === id); if (!record) throw new Error("Package is not installed"); record.state = state; return record; });
  }
  async uninstallPackage(owner, type, id) {
    return this.#update(owner, (tenant) => { const next = tenant.packages.filter((item) => !(item.type === type && item.id === id)); if (next.length === tenant.packages.length) throw new Error("Package is not installed"); tenant.packages = next; return { type, id, removed: true }; });
  }
  #prepend(owner, key, record) { record = structuredClone(record); return this.#update(owner, (tenant) => { tenant[key] = [record, ...(tenant[key] ?? [])].slice(0, 25); return record; }); }
  async addPricingRun(owner, run) { return this.#prepend(owner, "pricingRuns", run); }
  async addSeoAudit(owner, audit) { return this.#prepend(owner, "seoAudits", audit); }
  async addSearchConsoleImport(owner, snapshot) { return this.#prepend(owner, "searchConsoleImports", snapshot); }
  #upsert(owner, key, items) { items = structuredClone(items); return this.#update(owner, (tenant) => { const existing = new Map((tenant[key] ?? []).map((item) => [item.id, item])); for (const item of items) existing.set(item.id, item); tenant[key] = [...existing.values()].slice(-100); return tenant[key]; }); }
  async saveSeoOpportunities(owner, opportunities) { return this.#upsert(owner, "seoOpportunities", opportunities); }
  async saveSeoExperiment(owner, experiment) { const id = experiment.id; const records = await this.#upsert(owner, "seoExperiments", [experiment]); return records.find((record) => record.id === id); }
  async seedDemo(owner) {
    const tenant = await this.get(owner);
    const profile = { ...tenant.profile, businessName: "ABizCreator Demo", legalName: "ABizCreator Demo Workspace", industry: "Printing and creative services", description: "A Jaipur printing, design and digital services business used for safe BusinessOS staging.", website: "https://demo.example.com", phone: "+91 90000 00000", whatsapp: "+91 90000 00000", address: "Demo Address, Vaishali Nagar", city: "Jaipur", state: "Rajasthan", country: "India", postalCode: "302021", serviceAreas: ["Jaipur", "Vaishali Nagar"], goals: ["Increase qualified printing enquiries", "Improve local SEO visibility", "Reduce quote response time"], aiMode: "balanced", localModel: "qwen3:4b-instruct", environment: "demo", externalWritesEnabled: false };
    const samples = [
      { sku: "BRO-100", name: "A4 Brochure Printing", description: "Full-colour brochure printing with multiple paper and finish options.", category: "Brochures", price: 1200, cost: 700, currency: "INR", unit: "100 copies", attributes: { size: "A4", finish: "matte" } },
      { sku: "CAR-250", name: "Premium Visiting Cards", description: "Premium business cards for Jaipur companies.", category: "Business Cards", price: 900, cost: 460, currency: "INR", unit: "250 cards", attributes: { gsm: 350, finish: "matte" } },
      { sku: "CAT-050", name: "Product Catalog Printing", description: "Bound product catalog design and printing.", category: "Catalogs", price: 6500, cost: 4100, currency: "INR", unit: "50 copies", attributes: { pages: 24 } },
    ];
    await this.#update(owner, (current) => { current.profile = profile; current.catalog = []; });
    const catalog = await this.importCatalog(owner, samples);
    return { profile, catalog };
  }
}
const numeric = (value) => {
  if (value === "" || value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error("Catalog price and cost must be non-negative numbers");
  return number;
};
