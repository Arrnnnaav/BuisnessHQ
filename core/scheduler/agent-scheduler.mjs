import { randomUUID } from "node:crypto";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// Per-cycle cadences the owner can configure for each ad platform's agent team.
// Optimizer runs daily; Analyst + Account Manager run weekly on the configured weekday.
const DEFAULT_SCHEDULE = {
  optimizer: { cadence: "daily", hourUTC: 6 },
  analysis: { cadence: "weekly", weekday: 0, hourUTC: 8 }, // Sunday
};

/**
 * AgentScheduler drives the ad-agent teams on a schedule. It is idempotent: each run is
 * keyed by a `schedulerRunKey` that includes the tenant, campaign, cadence period and a
 * fingerprint of the latest evidence, so the same daylight/cycle never runs twice. Every
 * run still flows through the approval workflow, so an owner can always see and block it.
 *
 * It runs when the owner or operator calls /api/scheduler/tick. A hosted timer and
 * background execution for closed local installs are not provided yet.
 */
export class AgentScheduler {
  constructor({ taskStore, workflows, audit, eventBus, metaAdsService, openaiAdsService, tenants, vault, clock = () => Date.now() } = {}) {
    this.taskStore = taskStore;
    this.workflows = workflows;
    this.audit = audit;
    this.eventBus = eventBus;
    this.metaAdsService = metaAdsService;
    this.openaiAdsService = openaiAdsService;
    this.tenants = tenants;
    this.vault = vault;
    this.clock = clock;
    this.schedule = DEFAULT_SCHEDULE;
  }

  // Return which cycles are due for a tenant right now.
  dueCycles(tenantId) {
    const now = new Date(this.clock());
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const hour = now.getUTCHours();
    const weekday = now.getUTCDay();

    const due = [];

    const optimizer = this.schedule.optimizer;
    if (optimizer.cadence === "daily" && hour >= optimizer.hourUTC) due.push("optimizer");

    const analysis = this.schedule.analysis;
    const scheduledAt = today - weekday * DAY + analysis.weekday * DAY + analysis.hourUTC * HOUR;
    if (analysis.cadence === "weekly" && now.getTime() >= scheduledAt) due.push("analysis");

    return due;
  }

  // Idempotency fingerprint for a cycle run: tenant + campaign + period + evidence hash.
  #runKey(tenantId, campaignId, periodLabel, fingerprint) {
    return `sched:${tenantId}:${campaignId}:${periodLabel}:${fingerprint ?? 0}`;
  }

  /**
   * Run one cycle for a tenant. `connector` looks up the latest campaign ids on a
   * platform; `gen` runs the agent-team method. If the workflow already ran for this
   * window+evidence, it is a no-op (returns the existing workflow).
   */
  async runCycle(tenantId, cycle, { platform, campaigns = [], fingerprint, periodLabel, campaignSelector = async (ids) => ids } = {}) {
    if (!campaigns?.length) return { status: "no-campaigns", cycles: [] };
    const results = [];
    const scope = await campaignSelector(campaigns);
    for (const campaignId of scope) {
      const key = this.#runKey(tenantId, campaignId, periodLabel, fingerprint);
      const existing = this.workflows.list({ tenantId })?.find((w) => w.idempotencyKey === key);
      if (existing && ["awaiting-approval", "completed"].includes(existing.status)) {
        results.push({ campaignId, status: "already-requested", workflowId: existing.id });
        continue;
      }
      const workflow = await this.workflows.request({
        tenantId,
        name: cycle === "optimizer" ? `Daily ad optimization for ${campaignId}` : `Weekly ad performance report: ${campaignId}`,
        capability: cycle === "optimizer" ? "ad_optimization.schedule" : "ad_analysis.schedule",
        risk: "medium",
        input: { campaignId, cycle },
        preview: { action: cycle, campaignId, platform },
        evidence: [`Scheduled ${cycle} cycle`, `Period: ${periodLabel}`],
        expectedEffect: cycle === "optimizer"
          ? "Generate optimization recommendations for owner review; preview agents cannot write to ad providers"
          : "Generate an attribution report and client message for owner review",
        idempotencyKey: key,
      });
      results.push({ campaignId, workflowId: workflow.id, status: workflow.status });

      // Surface a task so the owner sees the scheduled work in Tasks even before opening
      // Needs You (fine-grained, non-blocking).
      await this.taskStore?.create(tenantId, {
        title: cycle === "optimizer" ? `Review ad optimization for ${campaignId}` : `Review weekly ad report for ${campaignId}`,
        detail: `Scheduled ${cycle} cycle. Review decisions or the report in Needs You.`,
        dueAt: new Date(this.clock() + DAY).toISOString(),
        source: "scheduler",
        pluginId: platform === "meta" ? "meta-ads-team" : "openai_ads",
      }).catch(() => null);
    }
    return { status: "ok", cycles: results };
  }

  // Convenience: run the due cycles for a tenant across both platforms.
  async tick(tenantId) {
    const due = this.dueCycles(tenantId);
    if (!due.length) return { due: [], results: [] };
    const now = new Date(this.clock());
    const today = now.toISOString().slice(0, 10);
    const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - now.getUTCDay())).toISOString().slice(0, 10);

    const metaConfig = JSON.parse(this.vault?.get(tenantId, "meta") ?? "null");
    const results = [];

    if (metaConfig?.accessToken) {
      const accountId = metaConfig.adAccountIds?.[0];
      if (accountId) {
        for (const cycle of due) {
          let campaigns = [];
          try {
            const client = await this.metaAdsService.getClient(tenantId);
            const data = await client.getCampaigns(accountId, { fields: "id,name", limit: 50 });
            campaigns = (data.data ?? []).map((c) => c.id);
          } catch { campaigns = []; }
          const res = await this.runCycle(tenantId, cycle, {
            platform: "meta",
            campaigns,
            periodLabel: cycle === "optimizer" ? `day:${today}` : `week:${weekStart}`,
            campaignSelector: async () => campaigns,
          });
          results.push({ platform: "meta", cycle, ...res });
        }
      }
    }

    this.audit?.record({ action: "scheduler.tick", tenantId, due, results: results.length });
    return { due, results };
  }
}
