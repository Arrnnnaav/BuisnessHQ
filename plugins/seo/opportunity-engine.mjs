import { createHash, randomUUID } from "node:crypto";

const TYPES = new Set(["low_ctr", "ranking_gap", "ranking_drop"]);
const freeze = (value) => Object.freeze(structuredClone(value));
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalize = (row) => ({ query: String(row.query ?? row.keys?.[0] ?? "").trim(), page: String(row.page ?? row.keys?.[1] ?? "").trim(), clicks: Number(row.clicks ?? 0), impressions: Number(row.impressions ?? 0), ctr: Number(row.ctr ?? 0), position: Number(row.position ?? 0), previousPosition: row.previousPosition == null ? null : Number(row.previousPosition) });

export class SeoOpportunityEngine {
  classify(row) {
    if (row.previousPosition != null && row.position - row.previousPosition >= 3) return "ranking_drop";
    if (row.impressions >= 100 && row.position >= 3 && row.position <= 10 && row.ctr < 0.02) return "low_ctr";
    if (row.impressions >= 50 && row.position > 10 && row.position <= 20) return "ranking_gap";
    return null;
  }

  discover({ tenantId, rows, pages = [], companyBrainRefs = [], searchConsoleSnapshotRef, period = "last_28_days" }) {
    const normalized = rows.map(normalize).filter((row) => row.query && row.impressions > 0);
    return normalized.map((row) => {
      const type = this.classify(row); if (!type) return null; if (!TYPES.has(type)) throw new Error("Unsupported SEO opportunity type");
      const page = pages.find((candidate) => candidate.url === row.page);
      const businessValue = companyBrainRefs.some((reference) => typeof reference.value === "string" && reference.value.trim().length >= 3 && row.query.toLowerCase().includes(reference.value.trim().toLowerCase())) ? 0.95 : 0.7;
      const evidence = freeze({ query: row.query, page: row.page, period, clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position, previousPosition: row.previousPosition, opportunityType: type, baselineMetrics: { clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position }, companyBrainRefs: companyBrainRefs.map((reference) => reference.id), websiteSnapshotRef: page?.snapshotRef ?? null, searchConsoleSnapshotRef });
      return { id: randomUUID(), tenantId, type, page: row.page, primaryQuery: row.query, businessValue, confidence: Math.min(0.98, 0.65 + Math.min(row.impressions / 10_000, 0.25) + (page ? 0.08 : 0)), evidence, evidenceHash: hash(evidence), status: "discovered", createdAt: new Date().toISOString() };
    }).filter(Boolean).sort((left, right) => (right.businessValue * right.confidence) - (left.businessValue * left.confidence));
  }

  // AEO/GEO gaps come from the auditor's findings, not Search Console rows, so they are
  // derived here and discover() is unchanged. The same code on the same URL collapses into
  // one opportunity. Category "seo" rules (e.g. invalid JSON-LD, a stale sitemap) are not
  // AEO/GEO gaps and are skipped.
  discoverFromAudit({ tenantId, audit, companyBrainRefs = [] }) {
    const findings = audit?.aeoGeoFindings ?? (audit?.pages ?? []).flatMap((page) => (page.aeoGeoFindings ?? []).map((item) => ({ ...item, url: page.url })));
    const seen = new Set(); const opportunities = [];
    for (const item of findings) {
      const type = { aeo: "aeo_gap", geo: "geo_gap" }[item.category]; if (!type) continue;
      const page = item.url ?? audit?.startUrl ?? ""; const key = `${item.code}|${page}`; if (seen.has(key)) continue; seen.add(key);
      const evidence = freeze({ opportunityType: type, findingCode: item.code, severity: item.severity, fixType: item.fixType ?? null, message: item.message, page, auditId: audit?.id ?? null, websiteSnapshotRef: audit?.id ? `${audit.id}:${page}` : null, companyBrainRefs: companyBrainRefs.map((reference) => reference.id), details: { questions: item.questions ?? null, crawlers: item.crawlers ?? null } });
      opportunities.push({ id: randomUUID(), tenantId, type, page, findingCode: item.code, fixType: item.fixType ?? null, businessValue: { high: 0.9, medium: 0.75, low: 0.6, info: 0.2 }[item.severity] ?? 0.2, confidence: 0.9, evidence, evidenceHash: hash(evidence), status: "discovered", createdAt: new Date().toISOString() });
    }
    return opportunities.sort((left, right) => (right.businessValue * right.confidence) - (left.businessValue * left.confidence));
  }
}

const AEO_GEO_TYPES = new Set(["aeo_gap", "geo_gap"]);
export { TYPES as SEO_OPPORTUNITY_TYPES, AEO_GEO_TYPES as AEO_GEO_OPPORTUNITY_TYPES };
