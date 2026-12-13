import { payloadHash } from "./validators.mjs";
import { allowedCrawlers, extractJsonLd, robotsBlocksAgent } from "../../core/seo/aeo-geo.mjs";

// Git-site fix lifecycle (spec R7). Two owner approvals, each a separate WorkflowEngine run:
//   1. site.git.pr.create      (medium): the exact file changes → a PR on a bos/ branch
//   2. site.production.merge   (high):   that PR at a pinned head sha → squash-merge
// Every write re-checks the kill switch at execution time, because an approval can outlive a
// switch that was turned off afterwards. The experiment is passed in and returned; the
// caller stores it. The evidence hash from the opportunity rides along in every run and
// audit entry.

const refuse = (code, message) => Object.assign(new Error(message), { code });
const approvedRun = (workflows, { tenantId, id, capability, experimentId }) => {
  const run = id ? workflows.list({ tenantId }).find((item) => item.id === id) : null;
  if (!run) throw refuse("site.approval.missing", `No ${capability} approval exists for this experiment`);
  if (run.capability !== capability) throw refuse("site.approval.wrong_capability", `Approval ${run.id} is for ${run.capability}, not ${capability}`);
  if (run.input?.experimentId !== experimentId) throw refuse("site.approval.mismatch", "Approval belongs to a different experiment");
  if (run.status !== "completed" || !run.decidedAt) throw refuse("site.approval.pending", `The ${capability} step must be approved by the owner first (status: ${run.status})`);
  return run;
};
const textOf = (html) => String(html ?? "").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, "\"").replace(/\s+/g, " ").trim();
const parse = (value) => { if (value && typeof value === "object") return value; try { return JSON.parse(String(value ?? "")); } catch { return null; } };

export class SiteFixService {
  constructor({ workflows, policy, audit, experiments, validator, fetchLive }) {
    Object.assign(this, { workflows, policy, audit, experiments, validator, fetchLive });
  }

  record(entry) { return this.audit?.record({ plugin: "seo", channel: "git", ...entry }); }

  // Validate typed changes against the files as they are now, then ask for approval 1.
  async propose({ tenantId, opportunity, changes, connector, siteUrl, externalWritesEnabled, verifiedLocations = [], knownPrices = [] }) {
    const current = await connector.snapshot(changes.map((change) => change.path));
    const withCurrent = changes.map((change) => ({ ...change, current: current.files.find((file) => file.path === change.path)?.content ?? null }));
    const validation = this.validator.validate({ changes: withCurrent, verifiedLocations, knownPrices });
    if (!validation.passed) { this.record({ action: "site.validation-failed", ownerId: tenantId, opportunityId: opportunity.id, evidenceHash: opportunity.evidenceHash, validation }); return { status: "VALIDATION_FAILED", validation }; }
    let experiment = this.experiments.createSiteFix({ tenantId, opportunity, changes, validation, siteUrl });
    experiment = this.experiments.transition(experiment, "AWAITING_APPROVAL");
    const approval = await this.workflows.request({ tenantId, name: `Open a website PR: ${opportunity.findingCode ?? opportunity.type} on ${opportunity.page}`, capability: "site.git.pr.create", externalWritesEnabled, input: { experimentId: experiment.id, changes: changes.map(({ path, type, content }) => ({ path, type, content })), evidenceHash: experiment.evidenceHash }, preview: { opportunity, changes: withCurrent.map(({ path, type, content, current: before }) => ({ path, type, before, after: content })), validation }, evidence: [opportunity.evidence], expectedEffect: "Open a pull request on a bos/ branch; the live site is unchanged until a separate publish approval", oldValue: withCurrent.map(({ path, current: before }) => ({ path, content: before })), newValue: changes.map(({ path, content }) => ({ path, content })), idempotencyKey: `site-pr:${experiment.id}` });
    experiment = { ...experiment, approvalWorkflowId: approval.id, snapshotCommitSha: current.commitSha };
    this.record({ action: approval.status === "blocked" ? "site.pr-blocked" : "site.proposal-awaiting-approval", ownerId: tenantId, experimentId: experiment.id, workflowRunId: approval.id, evidenceHash: experiment.evidenceHash, proposalHash: validation.proposalHash, reason: approval.policy?.reason });
    return { status: experiment.status, experiment, approval, validation };
  }

  // After approval 1: exactly the approved (possibly owner-edited) changes become the PR.
  async openDraft({ tenantId, experiment, connector, externalWritesEnabled, verifiedLocations = [], knownPrices = [] }) {
    const approval = approvedRun(this.workflows, { tenantId, id: experiment.approvalWorkflowId, capability: "site.git.pr.create", experimentId: experiment.id });
    this.policy.assertSiteWrite({ capability: "site.git.pr.create", externalWritesEnabled });
    const changes = approval.input.changes;
    const current = await connector.snapshot(changes.map((change) => change.path));
    const validation = this.validator.validate({ changes: changes.map((change) => ({ ...change, current: current.files.find((file) => file.path === change.path)?.content ?? null })), verifiedLocations, knownPrices });
    if (!validation.passed) { const failed = this.experiments.transition(experiment, "VALIDATION_FAILED", { validation }); this.record({ action: "site.approved-payload-validation-failed", ownerId: tenantId, experimentId: experiment.id, evidenceHash: experiment.evidenceHash, validation }); return failed; }
    let next = experiment.proposalVersions.at(-1)?.changes && payloadHash(experiment.proposalVersions.at(-1).changes.map(({ path, type, content }) => ({ path, type, content }))) !== payloadHash(changes) ? this.experiments.addProposal(experiment, { id: crypto.randomUUID(), changes, source: "owner-edit", createdAt: approval.decidedAt }) : experiment;
    next = this.experiments.transition(next, "APPROVED", { approvedVersion: next.proposalVersions.length, approvedPayloadHash: payloadHash(changes), approver: tenantId, approvalId: approval.id, approvedAt: approval.decidedAt });
    try {
      const draft = await this.workflows.executeOnce(approval.id, { tenantId, operation: () => connector.createDraft({ tenantId, experimentId: next.id, changes, title: `${next.findingCode ?? "SEO"} fix for ${next.page}` }) });
      next = this.experiments.transition(next, "PR_OPEN", { prNumber: draft.number, prUrl: draft.url, branch: draft.branch, headSha: draft.headSha, draftSnapshot: draft.snapshot });
      this.record({ action: "site.pr-opened", ownerId: tenantId, experimentId: next.id, workflowRunId: approval.id, approvalTimestamp: approval.decidedAt, evidenceHash: next.evidenceHash, approvedPayloadHash: next.approvedPayloadHash, prNumber: draft.number, branch: draft.branch, headSha: draft.headSha, baseSha: draft.baseSha });
      return next;
    } catch (error) {
      this.record({ action: "site.pr-failed", ownerId: tenantId, experimentId: next.id, evidenceHash: next.evidenceHash, error: error.message, code: error.code });
      return this.experiments.transition(next, "STAGING_WRITE_FAILED", { failure: error.message, failureCode: error.code ?? null });
    }
  }

  // The host builds the preview (site.preview.deploy is low risk and automatic); this only
  // looks for it. A head sha other than the approved one means someone pushed to the branch.
  async refreshDraft({ tenantId, experiment, connector, externalWritesEnabled }) {
    const draft = await connector.getDraft(experiment.prNumber);
    const drifted = draft.headSha !== experiment.headSha;
    if (drifted) this.record({ action: "site.pr-head-drift", ownerId: tenantId, experimentId: experiment.id, expected: experiment.headSha, actual: draft.headSha });
    if (experiment.status === "PR_OPEN" && draft.previewUrl && !drifted && externalWritesEnabled === true) {
      const run = await this.workflows.request({ tenantId, name: `Preview build for PR #${experiment.prNumber}`, capability: "site.preview.deploy", externalWritesEnabled, input: { experimentId: experiment.id, prNumber: experiment.prNumber, headSha: draft.headSha, previewUrl: draft.previewUrl, evidenceHash: experiment.evidenceHash }, idempotencyKey: `site-preview:${experiment.id}:${draft.headSha}` });
      this.record({ action: "site.preview-ready", ownerId: tenantId, experimentId: experiment.id, workflowRunId: run.id, previewUrl: draft.previewUrl, headSha: draft.headSha, evidenceHash: experiment.evidenceHash });
      return { experiment: this.experiments.transition(experiment, "PREVIEW_READY", { previewUrl: draft.previewUrl, previewSource: draft.previewSource }), draft };
    }
    return { experiment, draft };
  }

  // Approval 2 is requested only once the preview exists, for the exact approved head sha.
  async requestPublish({ tenantId, experiment, connector, externalWritesEnabled }) {
    if (experiment.status !== "PREVIEW_READY") throw refuse("site.publish.not_ready", `Publishing needs a ready preview first (status: ${experiment.status})`);
    const draft = await connector.getDraft(experiment.prNumber);
    if (draft.state !== "open") throw refuse("site.draft.closed", `PR #${experiment.prNumber} is ${draft.state}`);
    if (draft.headSha !== experiment.headSha) throw refuse("site.publish.head_changed", "The PR changed after it was approved; it must be approved again");
    // Checked before the run is created: a blocked run would keep its idempotency key and
    // shadow a later request made after the switch is turned back on.
    try { this.policy.assertSiteWrite({ capability: "site.production.merge", externalWritesEnabled }); }
    catch (error) { this.record({ action: "site.publish-blocked", ownerId: tenantId, experimentId: experiment.id, reason: error.message, code: error.code }); throw error; }
    const run = await this.workflows.request({ tenantId, name: `Publish website change: PR #${experiment.prNumber}`, capability: "site.production.merge", externalWritesEnabled, input: { experimentId: experiment.id, prNumber: experiment.prNumber, headSha: experiment.headSha, approvedPayloadHash: experiment.approvedPayloadHash, evidenceHash: experiment.evidenceHash }, preview: { prUrl: experiment.prUrl, previewUrl: experiment.previewUrl, files: draft.files }, expectedEffect: "Squash-merge the PR into the default branch; the host deploys it to the live site", idempotencyKey: `site-merge:${experiment.id}:${experiment.headSha}` });
    if (run.status === "blocked") { this.record({ action: "site.publish-blocked", ownerId: tenantId, experimentId: experiment.id, workflowRunId: run.id, reason: run.policy?.reason }); throw refuse("site.kill_switch", run.policy?.reason ?? "Publishing is blocked"); }
    this.record({ action: "site.publish-awaiting-approval", ownerId: tenantId, experimentId: experiment.id, workflowRunId: run.id, headSha: experiment.headSha, evidenceHash: experiment.evidenceHash });
    return this.experiments.transition(experiment, "AWAITING_PUBLISH", { publishWorkflowId: run.id });
  }

  async publish({ tenantId, experiment, connector, externalWritesEnabled }) {
    if (experiment.status !== "AWAITING_PUBLISH") throw refuse("site.publish.not_ready", `Nothing is awaiting publish (status: ${experiment.status})`);
    const run = approvedRun(this.workflows, { tenantId, id: experiment.publishWorkflowId, capability: "site.production.merge", experimentId: experiment.id });
    if (run.id === experiment.approvalWorkflowId) throw refuse("site.approval.reused", "Publishing needs its own approval");
    if (run.input.approvedPayloadHash !== experiment.approvedPayloadHash || run.input.headSha !== experiment.headSha) throw refuse("site.approval.mismatch", "The publish approval does not match the approved change");
    try { this.policy.assertSiteWrite({ capability: "site.production.merge", externalWritesEnabled }); }
    catch (error) { this.record({ action: "site.publish-refused", ownerId: tenantId, experimentId: experiment.id, workflowRunId: run.id, reason: error.message, code: error.code }); throw error; }
    const merged = await this.workflows.executeOnce(run.id, { tenantId, operation: () => connector.publish(experiment.prNumber, { expectedHeadSha: run.input.headSha }) });
    let next = this.experiments.transition(experiment, "PUBLISHED", { mergeCommitSha: merged.mergeCommitSha, publishedAt: merged.publishedAt, publishApprovalId: run.id, publishApprovedAt: run.decidedAt });
    this.record({ action: "site.published", ownerId: tenantId, experimentId: next.id, workflowRunId: run.id, approvalTimestamp: run.decidedAt, prNumber: next.prNumber, mergeCommitSha: merged.mergeCommitSha, headSha: run.input.headSha, approvedPayloadHash: next.approvedPayloadHash, evidenceHash: next.evidenceHash });
    next = await this.verify({ tenantId, experiment: next });
    return next;
  }

  // Post-publish: fetch the live site and check the approved values are served. A deploy
  // can lag the merge, so a miss leaves the experiment PUBLISHED and can be re-checked.
  async verify({ tenantId, experiment }) {
    if (experiment.status !== "PUBLISHED") throw refuse("site.verify.not_published", `Only a published change can be verified (status: ${experiment.status})`);
    const approved = experiment.proposalVersions.at(experiment.approvedVersion - 1)?.changes ?? experiment.proposalVersions.at(-1).changes;
    const checks = [];
    for (const change of approved) checks.push(...await this.checkLive(experiment.siteUrl, change));
    const verification = { passed: checks.length > 0 && checks.every((check) => check.passed), checks, verifiedAt: new Date().toISOString() };
    this.record({ action: verification.passed ? "site.verified" : "site.verification-pending", ownerId: tenantId, experimentId: experiment.id, evidenceHash: experiment.evidenceHash, verification });
    return verification.passed ? this.experiments.transition(experiment, "VERIFIED", { verification }) : { ...experiment, verification, updatedAt: verification.verifiedAt };
  }

  async checkLive(siteUrl, change) {
    const base = String(siteUrl ?? "").replace(/\/$/, ""); const check = (code, passed, message) => ({ code: `${change.path}#${code}`, passed: Boolean(passed), message });
    if (!base) return [check("site-url", false, "No site URL is configured")];
    if (change.type === "llms_txt") { const live = await this.fetchLive(`${base}/llms.txt`, { kind: "text" }); return [check("llms-served", live != null && live.trim() === String(change.content).trim(), "Live /llms.txt matches the approved file")]; }
    if (change.type === "crawler_policy") {
      const live = await this.fetchLive(`${base}/robots.txt`, { kind: "text" }); const policy = parse(change.content);
      const blocked = Object.entries(policy?.bots ?? {}).filter(([, value]) => value === false).map(([bot]) => bot);
      return [check("robots-served", live != null, "Live /robots.txt is served"), check("robots-allow", live != null && allowedCrawlers(policy).every((bot) => !robotsBlocksAgent(live, bot)), "Allowed crawlers are not blocked"), check("robots-block", live != null && blocked.every((bot) => robotsBlocksAgent(live, bot)), "Blocked crawlers are blocked")];
    }
    if (change.type === "meta") {
      const routes = parse(change.content) ?? {}; const before = parse(change.current) ?? {}; const results = [];
      for (const [route, entry] of Object.entries(routes)) {
        if (JSON.stringify(entry) === JSON.stringify(before[route]) && change.current != null) continue;
        const html = await this.fetchLive(`${base}${route}`, { kind: "html" }) ?? "";
        const title = textOf(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""); const description = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] ?? html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i)?.[1] ?? "";
        results.push(check(`title:${route}`, title === String(entry.title ?? "").trim(), `${route} serves the approved title`), check(`description:${route}`, textOf(description) === String(entry.description ?? "").trim(), `${route} serves the approved description`));
      }
      return results.length ? results : [check("meta-noop", true, "No route changed")];
    }
    if (change.type === "faq") {
      const faq = parse(change.content) ?? {}; const html = await this.fetchLive(`${base}${faq.route ?? "/"}`, { kind: "html" }) ?? ""; const body = textOf(html);
      return (faq.items ?? []).map((item, index) => check(`faq:${index}`, body.includes(String(item.q ?? item.question ?? "").trim()), `Question ${index + 1} is on the live page`));
    }
    if (change.type === "jsonld") {
      const node = parse(change.content) ?? {}; const html = await this.fetchLive(`${base}/`, { kind: "html" }) ?? ""; const { nodes } = extractJsonLd(html);
      const served = nodes.some((item) => JSON.stringify([item["@type"]].flat()) === JSON.stringify([node["@type"]].flat()) && (node.name === undefined || item.name === node.name) && JSON.stringify(item.sameAs ?? null) === JSON.stringify(node.sameAs ?? null));
      return [check("jsonld-served", served, "The approved JSON-LD is served on the home page")];
    }
    return [check("type", false, `No live check for ${change.type}`)];
  }

  // Before publish: close the PR and delete its branch. After publish: open a revert PR from
  // the draft-time snapshot (it needs its own approval to merge).
  async rollback({ tenantId, experiment, connector, externalWritesEnabled }) {
    if (!experiment.prNumber) throw refuse("site.rollback.nothing", "This experiment has no PR to roll back");
    this.policy.assertSiteWrite({ capability: "site.git.pr.rollback", externalWritesEnabled });
    const result = await connector.rollbackOwnedDraft(experiment.prNumber, experiment.draftSnapshot);
    this.record({ action: "site.rolled-back", ownerId: tenantId, experimentId: experiment.id, prNumber: experiment.prNumber, result, evidenceHash: experiment.evidenceHash });
    return this.experiments.transition(experiment, "ROLLED_BACK", { rollback: result, rolledBackAt: new Date().toISOString() });
  }
}
