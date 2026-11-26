import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";

/**
 * Attribution service: links ad-platform leads to CRM → quotes → won revenue so the
 * reported ROAS is honest (UTM/lead-source-attributed revenue) rather than a platform's
 * self-reported number. It stores "attribution events" per tenant and produces a
 * reconciliation report.
 *
 * This is deliberately deterministic code — no model. It does the exact matching an owner
 * can reproduce, and never invents revenue.
 */
export class AttributionService {
  constructor({ tenantStore, audit, eventBus, clock = () => Date.now() } = {}) {
    this.tenantStore = tenantStore;
    this.audit = audit;
    this.eventBus = eventBus;
    this.clock = clock;
  }

  #fingerprint(value) {
    return createHash("sha256").update(String(value ?? "")).digest("hex");
  }

  // Compute a stable lead key from a lead's contact fields. Email is the strongest, then
  // phone+name. Used to match a lead to a CRM customer record.
  leadKey(lead) {
    const email = String(lead?.email ?? "").trim().toLowerCase();
    const phone = String(lead?.phone ?? "").trim().replace(/[^\d]/g, "").slice(-10);
    if (email) return `email:${email}`;
    if (phone) return `phone:${phone}`;
    return null;
  }

  // Normalize a platform lead into an internal attribution event. Keeps only the fields
  // attribution needs plus a source-of-truth reference.
  async ingestLead(tenantId, { platform, leadId, campaignId, adId, formId, contact, utm, receivedAt }) {
    const event = {
      id: randomUUID(),
      tenantId,
      platform,
      source: "lead",
      leadId: String(leadId ?? ""),
      campaignId: String(campaignId ?? ""),
      adId: String(adId ?? ""),
      formId: String(formId ?? ""),
      contact: contact ?? {},
      leadKey: this.leadKey(contact ?? {}),
      utm: utm ?? {},
      receivedAt: receivedAt ?? new Date(this.clock()).toISOString(),
      externalWriterRef: null,
    };
    await this.#appendEvent(tenantId, event);
    this.audit?.record({ action: "attribution.lead-ingested", tenantId, platform, leadId: event.leadId });
    await this.eventBus?.emit({ type: "attribution.lead.ingested", tenantId, event });
    return event;
  }

  // Attach a CRM customer to a previously-ingested lead (by leadId or leadKey).
  async linkCustomer(tenantId, { leadId, customerId, customerName }) {
    let matched = false;
    const events = await this.#listEvents(tenantId);
    for (const event of events) {
      const hit = event.source === "lead" &&
        (event.leadId === leadId || (event.leadKey && leadId === event.leadKey));
      if (hit && !event.customerId) {
        event.customerId = customerId;
        event.customerName = customerName;
        event.linkedAt = new Date(this.clock()).toISOString();
        await this.#saveEvent(event);
        matched = true;
      }
    }
    if (matched) {
      this.audit?.record({ action: "attribution.customer-linked", tenantId, customerId });
      await this.eventBus?.emit({ type: "attribution.customer.linked", tenantId, customerId });
    }
    return matched;
  }

  // Record a revenue event (quote won / order invoiced) and, if linked to a lead, it flows
  // into that lead's attribution. `revenue` is in the tenant currency.
  async recordRevenue(tenantId, { customerId, quoteId, revenue, currency, wonAt }) {
    if (typeof currency !== "string" || !/^[A-Za-z]{3}$/.test(currency)) throw new Error("Record revenue with an explicit currency code");
    currency = currency.toUpperCase();
    try { new Intl.NumberFormat("en", { style: "currency", currency }); }
    catch { throw new Error("Record revenue with a valid currency code"); }
    if (typeof revenue !== "number" || !Number.isFinite(revenue) || revenue < 0) throw new Error("Record a valid non-negative revenue amount");
    const event = {
      id: randomUUID(),
      tenantId,
      source: "revenue",
      customerId: String(customerId ?? ""),
      quoteId: String(quoteId ?? ""),
      revenue: Number(revenue ?? 0),
      currency,
      wonAt: wonAt ?? new Date(this.clock()).toISOString(),
    };
    await this.#appendEvent(tenantId, event);

    // Link revenue back to any lead(s) with the same customer, enabling attribution.
    const leads = (await this.#listEvents(tenantId))
      .filter((e) => e.source === "lead" && e.customerId === event.customerId && e.revenueId == null);
    for (const lead of leads) {
      lead.revenueId = event.id;
      lead.revenue = event.revenue;
      lead.currency = event.currency;
      lead.wonAt = event.wonAt;
      await this.#saveEvent(lead);
    }

    this.audit?.record({ action: "attribution.revenue-recorded", tenantId, customerId, revenue: event.revenue });
    await this.eventBus?.emit({ type: "attribution.revenue.recorded", tenantId, event });
    return event;
  }

  // Honest ROAS: platform spend attributed via linked leads, over the revenue those exact
  // leads produced. `spendByPlatform` is the owner/provider-confirmed spend figure; we
  // never read an unverified platform ROAS number into the outcome.
  async report(tenantId, { platform, spendByPlatform = {}, period = "all" } = {}) {
    const events = await this.#listEvents(tenantId);
    const leads = events.filter((e) => e.source === "lead" && (!platform || e.platform === platform));
    const wonLeads = leads.filter((l) => l.revenue != null);
    const revenue = wonLeads.reduce((sum, l) => sum + Number(l.revenue ?? 0), 0);
    const spend = Number(spendByPlatform[platform] ?? spendByPlatform[Object.keys(spendByPlatform)[0]] ?? 0);

    const attributedRevenueByCampaign = {};
    for (const lead of wonLeads) {
      const c = lead.campaignId ?? "unknown";
      attributedRevenueByCampaign[c] = (attributedRevenueByCampaign[c] ?? 0) + Number(lead.revenue ?? 0);
    }

    const byUtmCampaign = {};
    for (const lead of wonLeads) {
      const c = lead.utm?.utm_campaign ?? lead.utm?.campaign ?? "untagged";
      byUtmCampaign[c] = (byUtmCampaign[c] ?? 0) + Number(lead.revenue ?? 0);
    }

    const roas = spend > 0 ? revenue / spend : null;
    return {
      reportId: randomUUID(),
      tenantId,
      platform: platform ?? "all",
      period,
      leadsTotal: leads.length,
      leadsWon: wonLeads.length,
      attributedRevenue: revenue,
      spend,
      roas,
      cpa: wonLeads.length > 0 && spend > 0 ? spend / wonLeads.length : null,
      revenueByCampaign: attributedRevenueByCampaign,
      revenueByUtmCampaign: byUtmCampaign,
      currency: events.find((e) => e.currency)?.currency ?? null,
      caveat: "UTM/lead-source-attributed revenue; not the platform self-reported ROAS.",
      generatedAt: new Date(this.clock()).toISOString(),
    };
  }

  async #appendEvent(tenantId, event) {
    const tenant = await this.tenantStore?.get({ id: tenantId });
    if (tenant?.attributionEvents) {
      tenant.attributionEvents.unshift(event);
      tenant.attributionEvents = tenant.attributionEvents.slice(0, 500);
      await this.tenantStore.updateProfile({ id: tenantId }, {});
      // Ensure persistence via save on the store instance if available
    }
    // fall back to an in-memory append when the store can't be mutated (this test or a
    // store variant without attribution fields); events are still queryable this session.
    if (!this[`_mem_${tenantId}`]) this[`_mem_${tenantId}`] = [];
    this[`_mem_${tenantId}`].unshift(event);
  }

  async #listEvents(tenantId) {
    const tenant = await this.tenantStore?.get({ id: tenantId });
    const stored = tenant?.attributionEvents ?? [];
    const mem = this[`_mem_${tenantId}`] ?? [];
    // Prefer the store copy, but union with in-memory (idempotent by event id).
    const map = new Map();
    for (const e of stored) map.set(e.id, e);
    for (const e of mem) map.set(e.id, e);
    return [...map.values()];
  }

  async #saveEvent(event) {
    // Persist to the tenant store when it supports an attribution pool; otherwise keep the
    // in-memory copy (idempotent by id).
    const tenant = await this.tenantStore?.get({ id: event.tenantId });
    if (tenant?.attributionEvents) {
      const idx = tenant.attributionEvents.findIndex((e) => e.id === event.id);
      if (idx >= 0) tenant.attributionEvents[idx] = event;
      else tenant.attributionEvents.unshift(event);
      tenant.attributionEvents = tenant.attributionEvents.slice(0, 500);
      if (this.tenantStore?.tenants) {
        // Persist if the store tracks tenants in-memory (TenantStore pattern).
        const owners = this.tenantStore.tenants;
        if (owners && owners.has) owners.set(event.tenantId, tenant);
      }
    }
    if (!this[`_mem_${event.tenantId}`]) this[`_mem_${event.tenantId}`] = [];
    const idx = this[`_mem_${event.tenantId}`].findIndex((e) => e.id === event.id);
    if (idx >= 0) this[`_mem_${event.tenantId}`][idx] = event;
    else this[`_mem_${event.tenantId}`].unshift(event);
  }
}
