import { randomUUID } from "node:crypto";
import { createStorageFactory } from "../storage/index.mjs";
import { addColumn, addRow, createWorkbook, importTables, mergeCells, updateCell, workbookImportReviewToken } from "../data/catalog-workbook.mjs";

const factory = createStorageFactory();

const emptyProfile = (owner) => ({
  ownerId: owner.id, businessName: "", legalName: "", industry: "", description: "",
  website: "", email: owner.email, phone: "", whatsapp: "", address: "", city: "",
  state: "", country: "India", postalCode: "", timezone: "Asia/Kolkata",
  currency: "INR", environment: "development", externalWritesEnabled: false,
  aiMode: "balanced", localModel: "qwen3:4b-instruct", serviceAreas: [],
  hours: {}, brandVoice: { tone: "professional and helpful", do: [], avoid: [] },
  goals: [], approvalPolicy: { autonomous: ["research", "draft", "audit"], approvalRequired: ["publish", "price-change", "financial", "negative-review"], ownerOnly: ["legal", "credentials", "brand-voice"] },
  integrations: {}
});

const numeric = (value) => value === "" || value == null ? null : Number(value);

/**
 * TenantStore - uses JSON adapter by default, swappable to Postgres
 */
export class TenantStore {
  constructor({ stateFile } = {}) {
    this.store = factory.createStore({
      stateFile,
      deserialize: (raw) => {
        const tenants = new Map();
        for (const tenant of raw.tenants ?? []) {
          tenants.set(tenant.ownerId, tenant);
        }
        return tenants;
      },
      serialize: (tenants) => ({ tenants: [...tenants.values()] }),
      initialState: new Map(),
    });
    this.tenants = null;
  }

  async load() {
    this.tenants = await this.store.load();
    return this;
  }

  async save() {
    await this.store.save();
  }

  async get(owner) {
    let tenant = this.tenants.get(owner.id);
    if (!tenant) {
      tenant = {
        ownerId: owner.id,
        profile: emptyProfile(owner),
        catalog: [],
        workbook: createWorkbook(),
        packages: [],
        pricingRuns: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      this.tenants.set(owner.id, tenant);
      await this.save();
    }
    if (!tenant.workbook) tenant.workbook = createWorkbook({ rows: tenant.catalog.map((item) => ({ cells: item })) });
    if (!tenant.packages) tenant.packages = [];
    return structuredClone(tenant);
  }

  async updateProfile(owner, changes) {
    const tenant = await this.get(owner);
    const profile = {
      ...tenant.profile,
      ...changes,
      ownerId: owner.id,
      email: changes.email ?? tenant.profile.email ?? owner.email,
      brandVoice: { ...tenant.profile.brandVoice, ...(changes.brandVoice ?? {}) },
      approvalPolicy: { ...tenant.profile.approvalPolicy, ...(changes.approvalPolicy ?? {}) }
    };
    this.tenants.set(owner.id, { ...tenant, profile, updatedAt: new Date().toISOString() });
    await this.save();
    return structuredClone(profile);
  }

  async importCatalog(owner, products) {
    const tenant = await this.get(owner);
    const existing = new Map(tenant.catalog.map((product) => [product.sku, product]));
    const timestamp = new Date().toISOString();
    for (const input of products) {
      const sku = String(input.sku ?? input.id ?? input.name ?? "").trim();
      const name = String(input.name ?? input.product ?? "").trim();
      if (!sku || !name) continue;
      existing.set(sku, {
        id: existing.get(sku)?.id ?? randomUUID(),
        sku, name,
        description: String(input.description ?? ""),
        category: String(input.category ?? "Uncategorized"),
        price: numeric(input.price),
        cost: numeric(input.cost),
        currency: String(input.currency ?? tenant.profile.currency),
        unit: String(input.unit ?? "item"),
        attributes: input.attributes ?? {},
        active: input.active !== false,
        source: input.source ?? "catalog import",
        updatedAt: timestamp,
        createdAt: existing.get(sku)?.createdAt ?? timestamp
      });
    }
    const next = { ...tenant, catalog: [...existing.values()], updatedAt: timestamp };
    this.tenants.set(owner.id, next);
    await this.save();
    return structuredClone(next.catalog);
  }

  async listCatalog(owner) {
    return (await this.get(owner)).catalog;
  }

  async getWorkbook(owner) {
    return (await this.get(owner)).workbook;
  }

  async updateWorkbook(owner, operation) {
    const tenant = await this.get(owner);
    let workbook = tenant.workbook;
    if (operation.type === "add-column") workbook = addColumn(workbook, operation);
    else if (operation.type === "add-row") workbook = addRow(workbook, operation.cells);
    else if (operation.type === "update-cell") workbook = updateCell(workbook, operation.rowId, operation.columnId, operation.value);
    else if (operation.type === "merge-cells") workbook = mergeCells(workbook, operation.range);
    else throw new Error("Unknown catalog workbook operation");
    this.tenants.set(owner.id, { ...tenant, workbook, updatedAt: new Date().toISOString() });
    await this.save();
    return workbook;
  }

  async importWorkbook(owner, tables, { reviewToken, requireReview = false } = {}) {
    const tenant = await this.get(owner);
    if (requireReview && (typeof reviewToken !== "string" || !reviewToken)) throw new Error("Review the import before applying it");
    if (requireReview && reviewToken !== workbookImportReviewToken(tenant.workbook, tables)) throw new Error("The catalog or file changed; review the import again");
    const result = importTables(tenant.workbook, tables);
    this.tenants.set(owner.id, { ...tenant, workbook: result.workbook, updatedAt: new Date().toISOString() });
    await this.save();
    return result;
  }

  async installPackage(owner, manifest) {
    const tenant = await this.get(owner);
    if (!manifest?.type || !manifest.id || !manifest.version) throw new Error("A package manifest is required");
    const existing = tenant.packages.find((item) => item.type === manifest.type && item.id === manifest.id);
    if (existing) {
      if (existing.version === manifest.version) return existing;
      existing.history = [...(existing.history ?? []), { version: existing.version, updatedAt: new Date().toISOString() }];
      existing.version = manifest.version;
      existing.capabilities = manifest.capabilities ?? [];
      existing.updatedAt = new Date().toISOString();
      tenant.updatedAt = existing.updatedAt;
      this.tenants.set(owner.id, tenant);
      await this.save();
      return structuredClone(existing);
    }
    const record = { type: manifest.type, id: manifest.id, version: manifest.version, state: "enabled", installedAt: new Date().toISOString(), capabilities: manifest.capabilities ?? [] };
    tenant.packages.push(record);
    this.tenants.set(owner.id, { ...tenant, updatedAt: new Date().toISOString() });
    await this.save();
    return structuredClone(record);
  }

  async setPackageState(owner, type, id, state) {
    if (!["enabled", "disabled"].includes(state)) throw new Error("Unknown package state");
    const tenant = await this.get(owner);
    const record = tenant.packages.find((item) => item.type === type && item.id === id);
    if (!record) throw new Error("Package is not installed");
    record.state = state;
    tenant.updatedAt = new Date().toISOString();
    this.tenants.set(owner.id, tenant);
    await this.save();
    return structuredClone(record);
  }

  async uninstallPackage(owner, type, id) {
    const tenant = await this.get(owner);
    const next = tenant.packages.filter((item) => !(item.type === type && item.id === id));
    if (next.length === tenant.packages.length) throw new Error("Package is not installed");
    tenant.packages = next;
    tenant.updatedAt = new Date().toISOString();
    this.tenants.set(owner.id, tenant);
    await this.save();
    return { type, id, removed: true };
  }

  async addPricingRun(owner, run) {
    const tenant = await this.get(owner);
    const pricingRuns = [run, ...(tenant.pricingRuns ?? [])].slice(0, 25);
    this.tenants.set(owner.id, { ...tenant, pricingRuns, updatedAt: new Date().toISOString() });
    await this.save();
    return structuredClone(run);
  }

  async addSeoAudit(owner, audit) {
    const tenant = await this.get(owner);
    const seoAudits = [audit, ...(tenant.seoAudits ?? [])].slice(0, 25);
    this.tenants.set(owner.id, { ...tenant, seoAudits, updatedAt: new Date().toISOString() });
    await this.save();
    return structuredClone(audit);
  }

  async addSearchConsoleImport(owner, snapshot) {
    const tenant = await this.get(owner);
    const searchConsoleImports = [snapshot, ...(tenant.searchConsoleImports ?? [])].slice(0, 25);
    this.tenants.set(owner.id, { ...tenant, searchConsoleImports, updatedAt: new Date().toISOString() });
    await this.save();
    return structuredClone(snapshot);
  }

  async saveSeoOpportunities(owner, opportunities) {
    const tenant = await this.get(owner);
    const existing = new Map((tenant.seoOpportunities ?? []).map((item) => [item.id, item]));
    for (const opportunity of opportunities) existing.set(opportunity.id, opportunity);
    const seoOpportunities = [...existing.values()].slice(-100);
    this.tenants.set(owner.id, { ...tenant, seoOpportunities, updatedAt: new Date().toISOString() });
    await this.save();
    return structuredClone(seoOpportunities);
  }

  async saveSeoExperiment(owner, experiment) {
    const tenant = await this.get(owner);
    const existing = new Map((tenant.seoExperiments ?? []).map((item) => [item.id, item]));
    existing.set(experiment.id, experiment);
    const seoExperiments = [...existing.values()].slice(-100);
    this.tenants.set(owner.id, { ...tenant, seoExperiments, updatedAt: new Date().toISOString() });
    await this.save();
    return structuredClone(experiment);
  }

  async seedDemo(owner) {
    const tenant = await this.get(owner);
    const timestamp = new Date().toISOString();
    const profile = {
      ...tenant.profile,
      businessName: "ABizCreator Demo",
      legalName: "ABizCreator Demo Workspace",
      industry: "Printing and creative services",
      description: "A Jaipur printing, design and digital services business used for safe BusinessOS staging.",
      website: "https://demo.example.com",
      phone: "+91 90000 00000",
      whatsapp: "+91 90000 00000",
      address: "Demo Address, Vaishali Nagar",
      city: "Jaipur",
      state: "Rajasthan",
      country: "India",
      postalCode: "302021",
      serviceAreas: ["Jaipur", "Vaishali Nagar"],
      goals: ["Increase qualified printing enquiries", "Improve local SEO visibility", "Reduce quote response time"],
      aiMode: "balanced",
      localModel: "qwen3:4b-instruct",
      environment: "demo",
      externalWritesEnabled: false
    };
    const samples = [
      { sku: "BRO-100", name: "A4 Brochure Printing", description: "Full-colour brochure printing with multiple paper and finish options.", category: "Brochures", price: 1200, cost: 700, currency: "INR", unit: "100 copies", attributes: { size: "A4", finish: "matte" } },
      { sku: "CAR-250", name: "Premium Visiting Cards", description: "Premium business cards for Jaipur companies.", category: "Business Cards", price: 900, cost: 460, currency: "INR", unit: "250 cards", attributes: { gsm: 350, finish: "matte" } },
      { sku: "CAT-050", name: "Product Catalog Printing", description: "Bound product catalog design and printing.", category: "Catalogs", price: 6500, cost: 4100, currency: "INR", unit: "50 copies", attributes: { pages: 24 } },
    ];
    this.tenants.set(owner.id, { ...tenant, profile, catalog: [], updatedAt: timestamp });
    await this.save();
    const catalog = await this.importCatalog(owner, samples);
    return { profile, catalog };
  }
}
