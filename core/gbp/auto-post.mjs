import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";
import { BusinessProfileClient } from "../../integrations/google/business-profile/client.mjs";

const WEEK = 7 * 24 * 60 * 60_000;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const unsafe = /\b(guarantee[ds]?|100%|free|discount|sale|limited[- ]time|cure[ds]?|best|#1)\b|\S+@\S+|(?:\+?\d[\d ()-]{8,}\d)/i;
const regulated = /\b(health|medical|pharma|alcohol|tobacco|cannabis|gambling|financial|firearm|adult)\b/i;

export function chooseGbpTopic(tenant, prior = []) {
  const profile = tenant?.profile ?? {};
  if (!profile.businessName || !profile.website || !profile.city || !/^https:\/\//i.test(profile.website)) return null;
  if (regulated.test(profile.industry ?? "")) return null;
  const used = new Set(prior.map((post) => post.sourceId));
  const rows = tenant.searchConsoleImports?.[0]?.rows ?? [];
  const candidates = (tenant.catalog ?? []).filter((item) => item.active !== false && typeof item.name === "string" && typeof item.description === "string")
    .map((item) => {
      const name = item.name.trim(); const description = item.description.replace(/\s+/g, " ").trim();
      const sourceId = hash(`${name.toLowerCase()}|${description.toLowerCase()}`);
      const summary = `${name} in ${profile.city}: ${description}`;
      const tokens = name.toLowerCase().split(/\W+/).filter((token) => token.length >= 4);
      const demand = rows.reduce((total, row) => total + (tokens.some((token) => String(row.query ?? row.keys?.[0] ?? "").toLowerCase().includes(token)) ? Number(row.impressions ?? 0) : 0), 0);
      return { sourceId, summary, name, demand: Number.isFinite(demand) ? demand : 0, evidence: { catalogId: item.id, catalogUpdatedAt: item.updatedAt, searchConsoleSnapshotId: tenant.searchConsoleImports?.[0]?.id ?? null } };
    })
    .filter((item) => !used.has(item.sourceId) && item.summary.length >= 80 && item.summary.length <= 750 && !unsafe.test(item.summary))
    .sort((a, b) => b.demand - a.demand || a.name.localeCompare(b.name));
  return candidates[0] ?? null;
}

export class GbpAutoPost {
  constructor({ stateFile, tenants, vault, oauth, audit, mayPost = () => true, clientFactory = (token) => new BusinessProfileClient({ accessToken: token }), clock = () => Date.now() } = {}) {
    this.stateFile = stateFile; this.tenants = tenants; this.vault = vault; this.oauth = oauth; this.audit = audit; this.mayPost = mayPost; this.clientFactory = clientFactory; this.clock = clock;
    this.records = new Map(); this.inflight = new Map(); this.saving = Promise.resolve();
  }
  async load() {
    if (!this.stateFile) return;
    try { for (const record of JSON.parse(await readFile(this.stateFile, "utf8"))) this.records.set(record.ownerId, record); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  async #save() {
    if (!this.stateFile) return;
    this.saving = this.saving.catch(() => {}).then(() => writeJsonAtomically(this.stateFile, [...this.records.values()]));
    await this.saving;
  }
  status(ownerId) {
    const record = this.records.get(ownerId);
    return { connected: Boolean(this.vault.get(ownerId, "google_business")), enabled: record?.enabled === true, location: record?.location ?? null, posts: record?.posts ?? [], lastError: record?.lastError ?? null };
  }
  async #client(ownerId) {
    let config = JSON.parse(this.vault.get(ownerId, "google_business") ?? "null");
    if (!config?.refreshToken) throw new Error("Connect Google Business Profile first");
    if (config.expiresAt < this.clock() + 60_000) { config = await this.oauth.refresh(config); await this.vault.set(ownerId, "google_business", JSON.stringify(config)); }
    return this.clientFactory(config.accessToken);
  }
  async locations(ownerId) {
    const client = await this.#client(ownerId);
    const accounts = await client.listAccounts();
    const groups = await Promise.all(accounts.map(async (account) => ({ account, locations: await client.listLocations(account.name) })));
    return groups.flatMap(({ account, locations }) => locations.map((location) => ({ parent: location.postParent, title: location.title ?? location.name, account: account.accountName ?? account.name })));
  }
  async reviews(ownerId, parent) {
    if (!this.mayPost(ownerId)) throw new Error("Enable the Google Business app first");
    if (!(await this.locations(ownerId)).some((item) => item.parent === parent)) throw new Error("Choose one of your connected Google Business locations");
    return (await this.#client(ownerId)).listReviews(parent);
  }
  async replyToReview(ownerId, name, comment) {
    if (!this.mayPost(ownerId)) throw new Error("Enable the Google Business app first");
    if ((await this.tenants.get({ id: ownerId })).profile.externalWritesEnabled !== true) throw new Error("Turn on external writes in Safety settings");
    const parent = String(name ?? "").replace(/\/reviews\/[^/]+$/, "");
    const review = (await this.reviews(ownerId, parent)).find((item) => item.name === name);
    if (!review) throw new Error("Review not found at your connected location");
    if (review.reviewReply?.comment) throw new Error("This review already has a reply; refresh before changing it");
    const result = await (await this.#client(ownerId)).replyToReview(name, comment);
    this.audit?.record({ action: "gbp.review-replied", ownerId, review: name, location: parent });
    return result;
  }
  async enable(ownerId, parent) {
    if (!this.mayPost(ownerId)) throw new Error("Enable the Google Business app before automatic posting");
    const tenant = await this.tenants.get({ id: ownerId });
    if (tenant.profile.externalWritesEnabled !== true) throw new Error("Turn on external writes in Safety settings before automatic posting");
    if (!chooseGbpTopic(tenant, this.records.get(ownerId)?.posts)) throw new Error("Add a real business name, HTTPS website, city and a useful active catalog description before automatic posting");
    const location = (await this.locations(ownerId)).find((item) => item.parent === parent);
    if (!location) throw new Error("Choose one of your connected Google Business locations");
    const current = this.records.get(ownerId);
    this.records.set(ownerId, { ownerId, enabled: true, location, posts: current?.posts ?? [], lastError: null, enabledAt: new Date(this.clock()).toISOString() });
    await this.#save();
    this.audit?.record({ action: "gbp.autopost-enabled", ownerId, location: parent });
    return this.status(ownerId);
  }
  async disable(ownerId) {
    const current = this.records.get(ownerId); if (!current) return this.status(ownerId);
    current.enabled = false; await this.#save();
    this.audit?.record({ action: "gbp.autopost-disabled", ownerId });
    return this.status(ownerId);
  }
  async disconnect(ownerId) {
    await this.disable(ownerId);
    await this.vault.remove(ownerId, "google_business");
    return this.status(ownerId);
  }
  async tick(ownerId) {
    if (this.inflight.has(ownerId)) return this.inflight.get(ownerId);
    const work = this.#tick(ownerId).finally(() => this.inflight.delete(ownerId));
    this.inflight.set(ownerId, work); return work;
  }
  async #tick(ownerId) {
    const record = this.records.get(ownerId);
    if (!record?.enabled) return { status: "off" };
    if (!this.mayPost(ownerId)) return { status: "paused", reason: "Google Business app is disabled" };
    const tenant = await this.tenants.get({ id: ownerId });
    if (tenant.profile.externalWritesEnabled !== true) return { status: "paused", reason: "External writes are off" };
    const latest = record.posts.filter((item) => item.status === "submitted").at(-1);
    if (latest && this.clock() - Date.parse(latest.submittedAt) < WEEK) return { status: "waiting", nextAt: new Date(Date.parse(latest.submittedAt) + WEEK).toISOString() };
    const pending = record.posts.find((item) => item.status === "pending");
    if (pending && this.clock() - Date.parse(pending.attemptedAt) < 24 * 60 * 60_000) return { status: "reconciling" };
    const topic = pending ?? chooseGbpTopic(tenant, record.posts);
    if (!topic) return { status: "needs-fresh-facts" };
    try {
      const client = await this.#client(ownerId);
      const existing = (await client.listPosts(record.location.parent)).find((item) => item.summary === topic.summary);
      if (!pending) { record.posts.push({ ...topic, status: "pending", attemptedAt: new Date(this.clock()).toISOString() }); await this.#save(); }
      const current = await this.tenants.get({ id: ownerId });
      if (record.enabled !== true || !this.mayPost(ownerId) || current.profile.externalWritesEnabled !== true) return { status: "paused" };
      const post = existing ?? await client.createPost(record.location.parent, topic.summary, tenant.profile.website);
      const item = record.posts.find((candidate) => candidate.sourceId === topic.sourceId);
      item.status = "submitted"; item.providerPost = post.name; item.providerState = post.state ?? "PROCESSING"; item.submittedAt = new Date(this.clock()).toISOString();
      record.lastError = null; await this.#save();
      this.audit?.record({ action: "gbp.post-submitted", ownerId, location: record.location.parent, sourceId: topic.sourceId, providerPost: post.name });
      return { status: "submitted", post: item };
    } catch (error) {
      record.lastError = error.message; await this.#save();
      this.audit?.record({ action: "gbp.post-failed", ownerId, reason: error.message });
      return { status: "error", error: error.message };
    }
  }
}
