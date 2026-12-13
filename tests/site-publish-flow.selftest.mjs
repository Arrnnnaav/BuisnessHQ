import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuditLog } from "../core/runtime/audit-log.mjs";
import { PolicyEngine } from "../core/runtime/policy-engine.mjs";
import { WorkflowEngine } from "../core/runtime/workflow-engine.mjs";
import { GitSiteConnector } from "../integrations/git-site/connector.mjs";
import { SeoOpportunityEngine } from "../plugins/seo/opportunity-engine.mjs";
import { SeoExperimentService } from "../plugins/seo/experiment-service.mjs";
import { SiteChangeValidator } from "../plugins/seo/validators.mjs";
import { SiteFixService } from "../plugins/seo/site-fix-service.mjs";
import { analyzeSiteSignals } from "../core/seo/aeo-geo.mjs";
import { FakeGitHub, siteFiles } from "./fixtures/fake-github.mjs";

// The git-site lifecycle end to end, through the real WorkflowEngine, PolicyEngine and
// AuditLog, with only GitHub and the live site faked. Two separate owner approvals; the
// kill switch stops every write; publish is refused without its own approval.

const dataRoot = mkdtempSync(join(tmpdir(), "bos-site-flow-"));
process.env.BUSINESSOS_DATA_ROOT = dataRoot;
try {
  const TOKEN = "ghp_flow_TOKEN_456"; const TENANT = "owner-1"; const SITE = "https://example.com";
  const policy = new PolicyEngine();
  const audit = new AuditLog({ stateFile: join(dataRoot, "audit.jsonl") });
  const workflows = new WorkflowEngine({ policyEngine: policy, audit, stateFile: join(dataRoot, "workflows.json") }); await workflows.load();
  const experiments = new SeoExperimentService();

  // ---- policy table ------------------------------------------------------------------------
  const decide = (capability, extra = {}) => policy.evaluate({ capability, risk: "low", externalWritesEnabled: true, ...extra });
  assert.deepEqual([decide("site.git.pr.create").risk, decide("site.git.pr.create").requiresApproval], ["medium", true], "caller cannot downgrade risk");
  assert.deepEqual([decide("site.preview.deploy").risk, decide("site.preview.deploy").requiresApproval], ["low", false]);
  assert.deepEqual([decide("site.production.merge").risk, decide("site.production.merge").requiresApproval], ["high", true]);
  for (const capability of ["site.git.force_push", "site.file.outside_manifest", "site.anything.else"]) assert.equal(decide(capability).allowed, false, capability);
  for (const capability of ["site.git.pr.create", "site.preview.deploy", "site.production.merge"]) assert.equal(decide(capability, { externalWritesEnabled: false }).allowed, false, `kill switch blocks ${capability}`);
  assert.equal(policy.evaluate({ capability: "site.production.merge" }).allowed, false, "absent switch counts as off");
  assert.equal(policy.evaluate({ capability: "wordpress.staging.draft.create", risk: "high" }).requiresApproval, true, "WordPress policy unchanged");
  assert.equal(policy.evaluate({ capability: "wordpress.production.publish", risk: "low" }).allowed, false);

  // ---- fakes -------------------------------------------------------------------------------
  const github = new FakeGitHub({ token: TOKEN, files: siteFiles() });
  const connector = new GitSiteConnector({ owner: "acme", repo: "site", token: TOKEN, siteUrl: SITE, fetchImpl: github.fetch });
  // The "host": the live site serves whatever is on main (as if every merge deployed instantly).
  let deployed = true;
  const fetchLive = async (url, { kind }) => {
    const path = new URL(url).pathname; const files = deployed ? github.mainFiles() : siteFiles();
    if (path === "/llms.txt") return files["public/llms.txt"] ?? null;
    if (path === "/robots.txt") return "User-agent: *\nAllow: /\n";
    return kind === "html" ? `<html><head><title>Acme</title><script type="application/ld+json">${files["content/schema/organization.json"]}</script></head><body></body></html>` : null;
  };
  const service = new SiteFixService({ workflows, policy, audit, experiments, validator: new SiteChangeValidator(), fetchLive });

  // ---- evidence: an audit finding becomes a geo_gap opportunity ---------------------------------
  const findings = analyzeSiteSignals({ llmsTxt: null, robotsTxt: "", sitemapXml: "<urlset><url><lastmod>2026-09-01</lastmod></url></urlset>", now: Date.parse("2026-09-25") });
  const [opportunity] = new SeoOpportunityEngine().discoverFromAudit({ tenantId: TENANT, audit: { id: "audit-1", startUrl: SITE, aeoGeoFindings: findings.map((item) => ({ ...item, url: SITE })) } });
  assert.equal(opportunity.type, "geo_gap"); assert.equal(opportunity.findingCode, "missing-llms-txt");
  const llms = "# Acme\n\n> Acme prints brochures and business cards for small businesses.\n\n## Pages\n\n- [Home](https://example.com/)\n";
  const changes = [{ path: "public/llms.txt", type: "llms_txt", content: llms }];

  // ---- kill switch on: the PR approval is blocked outright ---------------------------------------
  const blocked = await service.propose({ tenantId: TENANT, opportunity, changes, connector, siteUrl: SITE, externalWritesEnabled: false });
  assert.equal(blocked.approval.status, "blocked");
  await assert.rejects(service.openDraft({ tenantId: TENANT, experiment: blocked.experiment, connector, externalWritesEnabled: false }), (error) => error.code === "site.approval.pending");
  assert.equal(github.writes().length, 0, "nothing reaches GitHub while the switch is off");

  // ---- invalid payloads never reach approval ------------------------------------------------------
  const invalid = await service.propose({ tenantId: TENANT, opportunity, changes: [{ path: "public/llms.txt", type: "llms_txt", content: "no heading, guaranteed #1" }], connector, siteUrl: SITE, externalWritesEnabled: true });
  assert.equal(invalid.status, "VALIDATION_FAILED");

  // ---- approval 1 -------------------------------------------------------------------------------
  const proposed = await service.propose({ tenantId: TENANT, opportunity, changes, connector, siteUrl: SITE, externalWritesEnabled: true });
  let experiment = proposed.experiment;
  assert.equal(experiment.status, "AWAITING_APPROVAL"); assert.equal(proposed.approval.status, "awaiting-approval"); assert.equal(proposed.approval.risk, "medium");
  assert.equal(experiment.evidenceHash, opportunity.evidenceHash);
  await assert.rejects(service.openDraft({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true }), (error) => error.code === "site.approval.pending", "no PR before approval");
  await workflows.decide(proposed.approval.id, "approved", { tenantId: TENANT });
  // Approved, but the switch was turned off afterwards: still refused at execution time.
  await assert.rejects(service.openDraft({ tenantId: TENANT, experiment, connector, externalWritesEnabled: false }), (error) => error.code === "site.kill_switch");
  assert.equal(github.writes().length, 0);

  experiment = await service.openDraft({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true });
  assert.equal(experiment.status, "PR_OPEN"); assert.equal(experiment.branch, `bos/${experiment.id}`); assert.ok(experiment.prNumber);
  assert.equal(github.mainFiles()["public/llms.txt"], undefined, "the live branch is untouched by the PR");

  // ---- preview -----------------------------------------------------------------------------------
  await assert.rejects(service.requestPublish({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true }), (error) => error.code === "site.publish.not_ready", "no publish before a preview");
  ({ experiment } = await service.refreshDraft({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true }));
  assert.equal(experiment.status, "PR_OPEN", "no preview yet");
  github.deployments.push({ id: 1, sha: experiment.headSha }); github.deploymentStatuses.set(1, [{ state: "success", environment_url: "https://site-bos.vercel.app" }]);
  ({ experiment } = await service.refreshDraft({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true }));
  assert.equal(experiment.status, "PREVIEW_READY"); assert.equal(experiment.previewUrl, "https://site-bos.vercel.app");
  assert.equal(workflows.list({ tenantId: TENANT }).find((run) => run.capability === "site.preview.deploy").status, "completed", "preview is automatic (low risk)");

  // ---- approval 2 --------------------------------------------------------------------------------
  await assert.rejects(service.requestPublish({ tenantId: TENANT, experiment, connector, externalWritesEnabled: false }), (error) => error.code === "site.kill_switch");
  experiment = await service.requestPublish({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true });
  assert.equal(experiment.status, "AWAITING_PUBLISH");
  const mergeRun = workflows.list({ tenantId: TENANT }).find((run) => run.id === experiment.publishWorkflowId);
  assert.equal(mergeRun.capability, "site.production.merge"); assert.equal(mergeRun.risk, "high"); assert.equal(mergeRun.status, "awaiting-approval");
  assert.notEqual(mergeRun.id, experiment.approvalWorkflowId);

  // Refused without the second approval, even though the first one is approved.
  const mainBefore = github.refs.get("heads/main");
  await assert.rejects(service.publish({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true }), (error) => error.code === "site.approval.pending");
  // Pointing publish at the first approval does not work either.
  await assert.rejects(service.publish({ tenantId: TENANT, experiment: { ...experiment, publishWorkflowId: experiment.approvalWorkflowId }, connector, externalWritesEnabled: true }), (error) => error.code === "site.approval.wrong_capability");
  assert.equal(github.refs.get("heads/main"), mainBefore);

  await workflows.decide(mergeRun.id, "approved", { tenantId: TENANT });
  // Approved, then the kill switch goes off: refused, and the refusal is audited.
  await assert.rejects(service.publish({ tenantId: TENANT, experiment, connector, externalWritesEnabled: false }), (error) => error.code === "site.kill_switch");
  assert.equal(github.refs.get("heads/main"), mainBefore, "kill switch leaves main untouched");
  assert.ok(audit.list({ action: "site.publish-refused" }).length >= 1);

  // ---- publish + verify ----------------------------------------------------------------------------
  const awaitingPublish = experiment; let publishCalls = 0; const providerPublish = connector.publish.bind(connector);
  connector.publish = async (...args) => { publishCalls++; return providerPublish(...args); };
  const concurrentPublishes = await Promise.allSettled([service.publish({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true }), service.publish({ tenantId: TENANT, experiment, connector, externalWritesEnabled: true })]);
  assert.equal(concurrentPublishes.filter((result) => result.status === "fulfilled").length, 1);
  experiment = concurrentPublishes.find((result) => result.status === "fulfilled").value;
  assert.equal((await service.publish({ tenantId: TENANT, experiment: awaitingPublish, connector, externalWritesEnabled: true })).mergeCommitSha, experiment.mergeCommitSha);
  assert.equal(publishCalls, 1, "Concurrent and retried publishing executes one provider merge"); connector.publish = providerPublish;
  assert.equal(experiment.status, "VERIFIED", JSON.stringify(experiment.verification));
  assert.equal(github.mainFiles()["public/llms.txt"], llms);
  assert.equal(github.pulls.get(experiment.prNumber).mergeMethod, "squash");
  experiment = experiments.transition(experiment, "MEASURING");
  assert.deepEqual(experiment.history.map((item) => item.status), ["CREATED", "AWAITING_APPROVAL", "APPROVED", "PR_OPEN", "PREVIEW_READY", "AWAITING_PUBLISH", "PUBLISHED", "VERIFIED", "MEASURING"]);
  assert.equal(experiment.evidenceHash, opportunity.evidenceHash, "the evidence hash survives the lifecycle");

  // ---- rollback after publish: a revert PR, main untouched -----------------------------------------
  const mainAfter = github.refs.get("heads/main");
  experiment = await service.rollback({ tenantId: TENANT, experiment, connector, externalWritesEnabled: false });
  assert.equal(experiment.status, "ROLLED_BACK"); assert.equal(experiment.rollback.action, "revert_pr_opened");
  assert.equal(github.refs.get("heads/main"), mainAfter);

  // ---- a deploy that lags: publish stays PUBLISHED until the live site catches up -------------------
  deployed = false;
  let second = (await service.propose({ tenantId: TENANT, opportunity, changes: [{ path: "content/schema/organization.json", type: "jsonld", content: { "@context": "https://schema.org", "@type": "Organization", name: "Acme", url: SITE, sameAs: ["https://www.linkedin.com/company/acme"] } }], connector, siteUrl: SITE, externalWritesEnabled: true })).experiment;
  await workflows.decide(second.approvalWorkflowId, "approved", { tenantId: TENANT });
  second = await service.openDraft({ tenantId: TENANT, experiment: second, connector, externalWritesEnabled: true });
  github.deployments.push({ id: 2, sha: second.headSha }); github.deploymentStatuses.set(2, [{ state: "success", environment_url: "https://two.vercel.app" }]);
  ({ experiment: second } = await service.refreshDraft({ tenantId: TENANT, experiment: second, connector, externalWritesEnabled: true }));
  second = await service.requestPublish({ tenantId: TENANT, experiment: second, connector, externalWritesEnabled: true });
  await workflows.decide(second.publishWorkflowId, "approved", { tenantId: TENANT });
  second = await service.publish({ tenantId: TENANT, experiment: second, connector, externalWritesEnabled: true });
  assert.equal(second.status, "PUBLISHED"); assert.equal(second.verification.passed, false);
  deployed = true;
  second = await service.verify({ tenantId: TENANT, experiment: second });
  assert.equal(second.status, "VERIFIED");

  // ---- rollback before publish closes the PR ----------------------------------------------------------
  let third = (await service.propose({ tenantId: TENANT, opportunity, changes: [{ path: "public/llms.txt", type: "llms_txt", content: `${llms}\n## More\n` }], connector, siteUrl: SITE, externalWritesEnabled: true })).experiment;
  await workflows.decide(third.approvalWorkflowId, "approved", { tenantId: TENANT });
  third = await service.openDraft({ tenantId: TENANT, experiment: third, connector, externalWritesEnabled: true });
  // Someone pushes to the bos/ branch after approval: publish can no longer be requested.
  github.deployments.push({ id: 3, sha: third.headSha }); github.deploymentStatuses.set(3, [{ state: "success", environment_url: "https://three.vercel.app" }]);
  ({ experiment: third } = await service.refreshDraft({ tenantId: TENANT, experiment: third, connector, externalWritesEnabled: true }));
  github.pushDirect(third.branch, { "public/llms.txt": "# Tampered\n" });
  await assert.rejects(service.requestPublish({ tenantId: TENANT, experiment: third, connector, externalWritesEnabled: true }), (error) => error.code === "site.publish.head_changed");
  third = await service.rollback({ tenantId: TENANT, experiment: third, connector, externalWritesEnabled: true });
  assert.equal(third.rollback.action, "closed"); assert.equal(github.refs.has(`heads/${third.branch}`), false);

  // ---- audit trail + safety over every GitHub request ----------------------------------------------------
  for (const action of ["site.proposal-awaiting-approval", "site.pr-opened", "site.preview-ready", "site.publish-awaiting-approval", "site.published", "site.verified", "site.rolled-back", "site.pr-blocked"]) assert.ok(audit.list({ action }).length >= 1, `audited: ${action}`);
  assert.ok(audit.list({ action: "site.published" }).every((entry) => entry.evidenceHash && entry.approvedPayloadHash && entry.workflowRunId));
  const everything = JSON.stringify(audit.list()) + JSON.stringify(workflows.list());
  assert.equal(everything.includes(TOKEN), false, "the token never reaches the audit log or workflow state");
  for (const call of github.writes().filter((item) => item.path.includes("/git/refs"))) { assert.match(call.body?.ref ?? call.path, /heads\/bos\//); if (call.method === "PATCH") assert.equal(call.body.force, false); }

  console.log("Site publish flow self-test passed (two approvals, kill switch at request and execution time, pinned merge, live verify, rollback before and after publish)");
} finally {
  rmSync(dataRoot, { recursive: true, force: true });
}
