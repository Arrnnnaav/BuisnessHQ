import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentScheduler } from "../core/scheduler/agent-scheduler.mjs";
import { AttributionService } from "../core/attribution/attribution-service.mjs";
import { TaskStore } from "../core/tasks/task-store.mjs";
import { WorkflowEngine } from "../core/runtime/workflow-engine.mjs";
import { PolicyEngine } from "../core/runtime/policy-engine.mjs";
import { AuditLog } from "../core/runtime/audit-log.mjs";
import { EventBus } from "../core/runtime/event-bus.mjs";
import { TenantStore } from "../core/data/tenant-store.mjs";
import { AppStore } from "../core/app-store.mjs";

async function test() {
  const root = await mkdtemp(join(tmpdir(), "businessos-scheduler-attribution-"));
  // Deterministic clock for scheduler cadence checks
  let now = Date.parse("2026-01-11T08:00:00Z"); // a Sunday 08:00 UTC → optimizer + analysis both due
  const clock = () => now;

  try {
    // Core services
    const store = new AppStore(join(root, "runtime-state.json"));
    const audit = new AuditLog({ stateFile: join(root, "audit.jsonl") });
    const events = new EventBus();
    const policyEngine = new PolicyEngine({ approvalRisk: "medium" });
    const workflowEngine = new WorkflowEngine({ policyEngine, eventBus: events, audit, stateFile: join(root, "workflows.json") });
    await workflowEngine.load();
    const tasks = new TaskStore({ stateFile: join(root, "tasks.json") });
    await tasks.load();
    const tenants = new TenantStore({ stateFile: join(root, "tenants.json") });
    await tenants.load();

    // ============ ATTRIBUTION ============
    console.log("Testing AttributionService...");
    const attribution = new AttributionService({ tenantStore: tenants, audit, eventBus: events, clock });
    const tenantId = "tenant-1";

    // Ingest a Meta lead with an UTM campaign
    const lead1 = await attribution.ingestLead(tenantId, {
      platform: "meta",
      leadId: "lead-1",
      campaignId: "camp_jaipur_brochures",
      adId: "ad-1",
      formId: "form-1",
      contact: { email: "customer@example.com", phone: "+919876543210" },
      utm: { utm_campaign: "jaipur_brochures" },
    });
    assert.ok(lead1.id);
    assert.equal(lead1.leadKey, "email:customer@example.com");

    // Ingest an OpenAI Ads lead (conversation context)
    const lead2 = await attribution.ingestLead(tenantId, {
      platform: "openai_ads",
      leadId: "lead-2",
      campaignId: "camp_chatgpt_visiting_cards",
      contact: { email: "owner@company.com" },
      utm: { utm_campaign: "chatgpt_visiting_cards" },
    });
    assert.ok(lead2.id);

    // Link customer (by leadKey) then record won revenue
    await attribution.linkCustomer(tenantId, { leadId: "email:customer@example.com", customerId: "cust-1", customerName: "Acme" });
    await assert.rejects(attribution.recordRevenue(tenantId, { customerId: "cust-1", quoteId: "quote-1", revenue: 5000 }), /currency/);
    await attribution.recordRevenue(tenantId, { customerId: "cust-1", quoteId: "quote-1", revenue: 5000, currency: "INR" });

    // Honest report with confirmed spend
    const metaReport = await attribution.report(tenantId, { platform: "meta", spendByPlatform: { meta: 2000 } });
    assert.equal(metaReport.attributedRevenue, 5000);
    assert.equal(metaReport.roas, 2.5);
    assert.equal(metaReport.leadsWon, 1);
    assert.ok(metaReport.caveat.includes("UTM/lead-source-attributed"));
    console.log("  ✓ lead ingest, customer link, revenue attribution, honest ROAS");

    // ============ SCHEDULER ============
    console.log("Testing AgentScheduler...");

    // Mock ad services with a mocked client returning one campaign
    const metaClient = {
      getCampaigns: async (accountId, opts) => ({ data: [{ id: "camp_jaipur_brochures" }, { id: "camp_2" }] }),
      getInsights: async () => ({}),
    };
    const metaAdsService = { getClient: async () => metaClient, companyBrain: {}, catalog: [] };
    const openaiClient = {
      getCampaigns: async (advertiserId, opts) => ({ data: [{ id: "camp_chatgpt_visiting_cards" }] }),
      getInsights: async () => ({}),
    };
    const openaiAdsService = { getClient: async () => openaiClient, companyBrain: {}, catalog: [] };

    // Mock vault returning connected configs
    const vault = {
      get: (ownerId, provider) => {
        if (provider === "meta") return JSON.stringify({ accessToken: "x", adAccountIds: ["act_1"] });
        if (provider === "openai_ads") return JSON.stringify({ accessToken: "y", advertiserIds: ["adv_1"] });
        return null;
      },
    };

    const scheduler = new AgentScheduler({
      taskStore: tasks, workflows: workflowEngine, audit, eventBus: events,
      metaAdsService, openaiAdsService, tenants, vault, clock,
    });

    // Due cycles: Sunday 07:00 UTC → optimizer + analysis both due
    assert.deepEqual(scheduler.dueCycles(tenantId), ["optimizer", "analysis"]);
    console.log("  ✓ due-cycle detection (daily optimizer + weekly analysis)");

    // OpenAI Ads scheduling stays disabled until provider reporting is accepted.
    const result = await scheduler.tick(tenantId);
    assert.ok(result.due.length === 2);
    // Meta runs optimizer + analysis on its 2 campaigns.
    const metaResults = result.results.filter((r) => r.platform === "meta");
    const oaiResults = result.results.filter((r) => r.platform === "openai_ads");
    assert.equal(metaResults.length, 2);
    assert.equal(oaiResults.length, 0);
    console.log("  ✓ tick runs Meta cycles and leaves OpenAI Ads read-only");

    // Idempotency: running again for the same window returns existing workflows, and creates a task
    const tasksAfter = tasks.list(tenantId);
    assert.ok(tasksAfter.some((t) => t.title.includes("Review")));
    assert.ok(tasksAfter.some((t) => t.pluginId === "meta-ads-team"));
    console.log("  ✓ scheduled work surfaced as Tasks");

    // Idempotency check: same window re-tick → workflow idempotency keys collide, returns already-requested
    const again = await scheduler.tick(tenantId);
    const already = again.results.flatMap((r) => r.cycles ?? []).filter((c) => c.status === "already-requested");
    assert.ok(already.length > 0, "expected already-requested for a repeated window");
    assert.equal(workflowEngine.list({ tenantId }).length, 4);
    now = Date.parse("2026-01-12T06:00:00Z");
    assert.deepEqual(scheduler.dueCycles(tenantId), ["optimizer", "analysis"], "Sunday analysis remains due when the app opens Monday");
    await scheduler.tick(tenantId);
    assert.equal(workflowEngine.list({ tenantId }).length, 6, "the next UTC day creates a new optimizer cycle without repeating weekly analysis");
    now = Date.parse("2026-01-18T08:00:00Z");
    await scheduler.tick(tenantId);
    assert.equal(workflowEngine.list({ tenantId }).length, 10, "a new UTC week creates both cycles again");
    console.log("  ✓ idempotency (no duplicate runs for the same window)");

    console.log("\n✅ All scheduler & attribution tests passed!");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test().catch((e) => { console.error(e); process.exit(1); });
