import { randomUUID } from "node:crypto";

const transitions = { CREATED: ["AWAITING_APPROVAL", "VALIDATION_FAILED", "CANCELLED"], AWAITING_APPROVAL: ["APPROVED", "REJECTED", "VALIDATION_FAILED", "CANCELLED"], APPROVED: ["STAGING_WRITE_STARTED", "CANCELLED"], STAGING_WRITE_STARTED: ["VERIFICATION_PENDING", "STAGING_WRITE_FAILED"], VERIFICATION_PENDING: ["ACTIVE", "VERIFICATION_FAILED"], ACTIVE: ["MEASURING", "CANCELLED"], MEASURING: ["COMPLETED", "CANCELLED"] };

// Git-site lifecycle (spec R7): AWAITING_APPROVAL → APPROVED → PR_OPEN → PREVIEW_READY →
// AWAITING_PUBLISH → PUBLISHED → VERIFIED → MEASURING. The WordPress transitions above are
// kept as they were; these are added alongside and reuse the existing failure states.
// ROLLED_BACK is the one new terminal state (PR closed, or a revert PR opened after publish).
const GIT_ADDITIONS = {
  APPROVED: ["PR_OPEN", "STAGING_WRITE_FAILED"],
  PR_OPEN: ["PR_OPEN", "PREVIEW_READY", "VERIFICATION_FAILED", "ROLLED_BACK", "CANCELLED"],
  PREVIEW_READY: ["PR_OPEN", "AWAITING_PUBLISH", "ROLLED_BACK", "CANCELLED"],
  AWAITING_PUBLISH: ["PR_OPEN", "PUBLISHED", "REJECTED", "ROLLED_BACK", "CANCELLED"],
  PUBLISHED: ["VERIFIED", "VERIFICATION_FAILED", "ROLLED_BACK"],
  VERIFIED: ["MEASURING", "ROLLED_BACK"],
  MEASURING: ["ROLLED_BACK"],
  VERIFICATION_FAILED: ["ROLLED_BACK"],
};
for (const [state, next] of Object.entries(GIT_ADDITIONS)) transitions[state] = [...new Set([...(transitions[state] ?? []), ...next])];
export const GIT_LIFECYCLE_STATES = Object.freeze(["PR_OPEN", "PREVIEW_READY", "AWAITING_PUBLISH", "PUBLISHED", "VERIFIED", "ROLLED_BACK"]);

export class SeoExperimentService {
  // A git-site fix: typed file changes derived from an AEO/GEO (or SEO) opportunity. The
  // evidence hash from the opportunity is carried through the whole lifecycle.
  createSiteFix({ tenantId, opportunity, changes, validation, siteUrl = null }) {
    if (!validation?.passed) throw new Error("Cannot create an experiment from a failed validation");
    const timestamp = new Date().toISOString(); const proposal = { id: randomUUID(), version: 1, changes: structuredClone(changes), createdAt: timestamp };
    return { id: randomUUID(), tenantId, channel: "git", opportunityId: opportunity.id, page: opportunity.page, siteUrl, findingCode: opportunity.findingCode ?? null, hypothesis: `Fixing ${opportunity.findingCode ?? opportunity.type} makes ${opportunity.page} easier for search and answer engines to understand and cite.`, primaryMetric: "aeo_geo_findings_resolved", secondaryMetrics: ["clicks", "impressions", "position"], baseline: structuredClone(opportunity.evidence?.baselineMetrics ?? null), evidence: structuredClone(opportunity.evidence), evidenceHash: opportunity.evidenceHash, proposalVersions: [proposal], approvedVersion: null, approvedPayloadHash: null, status: "CREATED", history: [{ status: "CREATED", at: timestamp }], measurementWindows: [7, 14, 28], createdAt: timestamp, updatedAt: timestamp };
  }
  create({ tenantId, opportunity, proposal, validation }) {
    if (!validation.passed) throw new Error("Cannot create an experiment from a failed validation");
    const timestamp = new Date().toISOString();
    return { id: randomUUID(), tenantId, opportunityId: opportunity.id, page: opportunity.page, hypothesis: `A more query-aligned title and meta description will improve CTR for ${opportunity.primaryQuery}.`, primaryMetric: "search_console_ctr", secondaryMetrics: ["clicks", "position", "leads"], baseline: structuredClone(opportunity.evidence.baselineMetrics), evidence: structuredClone(opportunity.evidence), evidenceHash: opportunity.evidenceHash, proposalVersions: [proposal], approvedVersion: null, approvedPayloadHash: null, status: "CREATED", history: [{ status: "CREATED", at: timestamp }], measurementWindows: [7, 14, 28], createdAt: timestamp, updatedAt: timestamp };
  }
  transition(experiment, status, details = {}) { if (!(transitions[experiment.status] ?? []).includes(status)) throw new Error(`Invalid SEO experiment transition ${experiment.status} → ${status}`); const at = new Date().toISOString(); return { ...experiment, ...details, status, updatedAt: at, history: [...experiment.history, { status, at, ...details.event }] }; }
  addProposal(experiment, proposal) { if (!["CREATED", "AWAITING_APPROVAL"].includes(experiment.status)) throw new Error("Proposal is frozen after approval"); return { ...experiment, proposalVersions: [...experiment.proposalVersions, { ...proposal, version: experiment.proposalVersions.length + 1 }] }; }
}
