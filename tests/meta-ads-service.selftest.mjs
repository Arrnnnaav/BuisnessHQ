import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MetaAdsService } from "../plugins/meta-ads-team/services/meta-ads-service.mjs";
import { TenantStore } from "../core/data/tenant-store.mjs";
import { CompanyBrain } from "../core/company_brain/engine.mjs";
import { AiRuntime } from "../core/ai/ai-runtime.mjs";
import { ModelRouter } from "../core/ai/model-router.mjs";
import { CredentialVault } from "../core/security/credential-vault.mjs";
import { AuditLog } from "../core/runtime/audit-log.mjs";
import { EventBus } from "../core/runtime/event-bus.mjs";
import { WorkflowEngine } from "../core/runtime/workflow-engine.mjs";
import { PolicyEngine } from "../core/runtime/policy-engine.mjs";
import { AppStore } from "../core/app-store.mjs";

async function test() {
  const root = await mkdtemp(join(tmpdir(), "businessos-meta-ads-service-"));

  try {
    // Setup core services
    const store = new AppStore(join(root, "runtime-state.json"));
    const audit = new AuditLog({ stateFile: join(root, "audit.jsonl") });
    const events = new EventBus();
    const policyEngine = new PolicyEngine();
    const workflowEngine = new WorkflowEngine({ policyEngine, eventBus: events, audit, stateFile: join(root, "workflows.json") });
    const vault = new CredentialVault({ stateFile: join(root, "vault.json"), keyFile: join(root, ".vault-key") });
    const auth = new (await import("../core/auth/auth-service.mjs")).AuthService({ stateFile: join(root, "auth.json") });
    const tenants = new TenantStore({ stateFile: join(root, "tenants.json") });
    const aiRuntime = new AiRuntime();
    const modelRouter = new ModelRouter({ configured: () => false });

    // Setup brain and catalog
    const CompanyBrainRegistry = (await import("../core/company_brain/registry.mjs")).CompanyBrainRegistry;
    const brains = new CompanyBrainRegistry({ dataRoot: join(root, "tenants") });
    await brains.get("test-tenant"); // Initialize brain for test-tenant
    const brain = await brains.get("test-tenant");
    await brain.add({ type: "fact", key: "primary_location", value: "Jaipur, Rajasthan", source: "test", confidence: 1, status: "verified" });
    await brain.add({ type: "fact", key: "service_brochures", value: "A4 brochure printing at ₹1200/100 copies", source: "catalog", confidence: 1, status: "verified" });

    const catalog = [
      { sku: "BRO-100", name: "A4 Brochure Printing", description: "Full-colour brochure printing", category: "Brochures", price: 1200, cost: 700, currency: "INR", unit: "100 copies", attributes: { size: "A4", finish: "matte" }, active: true }
    ];

    // Create Meta Ads Service
    const metaAdsService = new MetaAdsService({
      vault, audit, eventBus: events, workflowEngine, tenants,
      aiRuntime, modelRoute: modelRouter.select({ mode: "balanced" }),
      companyBrain: brains, catalog
    });

    // Mock tenant
    await auth.register({ name: "Test Owner", email: "test@meta.com", password: "password123456" });
    const login = await auth.login({ email: "test@meta.com", password: "password123456" });
    const user = auth.authenticate(login.session.token);

    // Load vault to generate key
    await vault.load();

    // Mock Meta config in vault
    await vault.set(user.id, "meta", JSON.stringify({
      accessToken: "mock-token",
      clientId: "mock-client-id",
      clientSecret: "mock-client-secret",
      adAccountIds: ["act_123456789"],
      pageIds: ["page_123456789"],
      expiresAt: Date.now() + 86400000
    }));

    // Mock the MetaClient via getClient
    const mockClient = {
      getInsights: async () => ({ data: [{ campaign_id: "camp_1", spend: 50000, impressions: 100000, clicks: 1000, ctr: 1.0, cpc: 50, cpm: 500, conversions: 50, cost_per_conversion: 1000, roas: 3.0 }] }),
      getCampaign: async () => ({ id: "camp_1", daily_budget: 100000, name: "Test Campaign" }),
      updateAdGroup: async () => ({ id: "ag_1", status: "PAUSED" }),
      updateCampaign: async () => ({ id: "camp_1", status: "ACTIVE" }),
      createCampaign: async () => ({ id: "camp_new", status: "PAUSED" }),
      createAdGroup: async () => ({ id: "ag_new", status: "PAUSED" }),
      getAdCreatives: async () => ({ data: [] }),
      getCustomAudiences: async () => ({ data: [] }),
      getLeads: async () => ({ data: [] }),
      getLeadgenForms: async () => ({ data: [] }),
      getBillingSummary: async () => ({ total_spend: 50000, currency: "INR" }),
      getRealtimeInsights: async () => ({})
    };
    metaAdsService.getClient = async () => mockClient;

    // Mock the AI runtime generate method
    const originalGenerate = aiRuntime.generate.bind(aiRuntime);
    aiRuntime.generate = async ({ route, apiKey, messages, structured, temperature }) => {
      // Return valid JSON based on the prompt type
      const prompt = messages[0]?.content ?? "";
      if (prompt.includes("Strategist")) {
        return {
          provider: "mock",
          model: "mock",
          text: JSON.stringify({
            objectives: ["lead_generation", "brand_awareness"],
            audienceSegments: [{ name: "Jaipur Businesses", locations: ["Jaipur"], interests: ["printing", "business cards"] }],
            budgetAllocation: { daily: 5000, total: 150000, tofu: 0.3, mofu: 0.4, bofu: 0.3 },
            creativeStrategy: { formats: ["single_image", "carousel", "video"], themes: ["professional", "trust"] },
            adFormats: ["single_image", "carousel"],
            kpis: { cpa_target: 200, roas_target: 3 },
            timeline: { phase1: "week_1-2", phase2: "week_3-4" },
            risks: ["budget_exhaustion", "creative_fatigue"]
          }),
          usage: { inputTokens: 100, outputTokens: 200 },
          durationMs: 10
        };
      }
      if (prompt.includes("Copywriter")) {
        return {
          provider: "mock",
          model: "mock",
          text: JSON.stringify({
            primaryTexts: ["Professional printing services in Jaipur", "Quality brochures for your business", "Fast turnaround printing"],
            headlines: ["Print Solutions Jaipur", "Business Cards & More", "Affordable Quality Printing"],
            descriptions: ["Full-color brochures", "Premium visiting cards", "Custom catalogs available"],
            ctas: ["Shop Now", "Get Quote", "Contact Us"],
            complianceNotes: "No before/after claims, no personal attributes"
          }),
          usage: { inputTokens: 100, outputTokens: 200 },
          durationMs: 10
        };
      }
      if (prompt.includes("Creative Director")) {
        return {
          provider: "mock",
          model: "mock",
          text: JSON.stringify({
            assets: [{ type: "single_image", specs: "1080x1080", concept: "Brochure showcase" }, { type: "carousel", specs: "1080x1080", cards: 3 }],
            formatSpecs: { feed: "1080x1080", stories: "1080x1920", reels: "1080x1920" },
            brandGuidelines: { colors: ["#0066ff", "#ffffff"], fonts: ["Inter", "Roboto"] },
            creativeRationale: "Professional imagery matching brand",
            productionNotes: "Use catalog photos"
          }),
          usage: { inputTokens: 100, outputTokens: 200 },
          durationMs: 10
        };
      }
      if (prompt.includes("Optimizer")) {
        return {
          provider: "mock",
          model: "mock",
          text: JSON.stringify({
            decisions: [
              { action: "increase_budget", target: "ad_group", parameter: "daily_budget", current_value: 1000, recommended_value: 1200, rationale: "High ROAS ad group", confidence: 0.9, expected_impact: { risk: "low" } }
            ]
          }),
          usage: { inputTokens: 100, outputTokens: 200 },
          durationMs: 10
        };
      }
      if (prompt.includes("Analyst")) {
        return {
          provider: "mock",
          model: "mock",
          text: JSON.stringify({
            summary: { spend: 50000, conversions: 50, roas: 3.0, cpa: 1000 },
            campaignBreakdown: [{ campaign_id: "camp_1", performance: "high" }],
            audienceInsights: { top_converting: "25-34 professionals" },
            creativePerformance: { best: "carousel" },
            budgetEfficiency: { waste: 5000, opportunities: ["scale_high_roas"] },
            recommendations: ["Scale winning ad groups", "Pause low performers"],
            forecast: { next_period_spend: 55000 }
          }),
          usage: { inputTokens: 100, outputTokens: 200 },
          durationMs: 10
        };
      }
      if (prompt.includes("Account Manager")) {
        return {
          provider: "mock",
          model: "mock",
          text: JSON.stringify({
            type: "weekly_update",
            subject: "Meta Ads Weekly Update",
            body: "Strong performance this week with 3.0 ROAS. Recommended actions: scale high performers.",
            actionRequired: true,
            attachments: []
          }),
          usage: { inputTokens: 100, outputTokens: 200 },
          durationMs: 10
        };
      }
      // Fallback
      return originalGenerate({ route, apiKey, messages, structured, temperature });
    };

    console.log("Testing Meta Ads Service...");

    // Test Strategist
    const strategy = await metaAdsService.runStrategist({
      tenantId: user.id,
      objectives: ["lead_generation", "brand_awareness"],
      targetAudience: { locations: ["Jaipur"], interests: ["printing", "business cards"] },
      budget: { daily: 5000, total: 150000 },
      constraints: { max_cpa: 200 }
    });
    assert.ok(strategy.id);
    assert.ok(strategy.objectives);
    assert.ok(strategy.audienceSegments);
    console.log("  ✓ Strategist");

    // Test Copywriter
    const copy = await metaAdsService.runCopywriter({
      tenantId: user.id,
      strategyBrief: strategy,
      campaignId: "camp_1",
      adGroupId: "ag_1",
      targeting: { locations: ["Jaipur"] },
      placements: ["feed", "stories"]
    });
    assert.ok(copy.id);
    assert.ok(copy.primaryTexts?.length >= 3);
    assert.ok(copy.headlines?.length >= 3);
    console.log("  ✓ Copywriter");

    // Test Creative Director
    const creative = await metaAdsService.runCreativeDirector({
      tenantId: user.id,
      strategyBrief: strategy,
      copyPackage: copy,
      catalog: [{ sku: "BRO-100", name: "A4 Brochure Printing", price: 1200, currency: "INR", images: [] }]
    });
    assert.ok(creative.id);
    assert.ok(creative.assets);
    console.log("  ✓ Creative Director");

    // Test Optimizer (with mocked client)
    const optimizerResult = await metaAdsService.runOptimizationCycle({
      tenantId: user.id,
      advertiserId: "act_123456789",
      campaignId: "camp_1"
    });
    assert.ok(Array.isArray(optimizerResult.decisions));
    console.log("  ✓ Optimizer");

    // Test Analyst + Account Manager (via runAnalysisCycle which gets the client)
    const { report, message: acctMessage } = await metaAdsService.runAnalysisCycle({
      tenantId: user.id,
      advertiserId: "act_123456789"
    });
    assert.ok(report.id);
    assert.ok(report.summary);
    console.log("  ✓ Analyst");
    assert.ok(acctMessage.id);
    assert.ok(acctMessage.body);
    console.log("  ✓ Account Manager");

    // Test Orchestrator full cycle (will hit approval)
    const cycleResult = await metaAdsService.runFullCycle({
      tenantId: user.id,
      objectives: ["lead_generation"],
      budget: { daily: 5000, total: 150000 },
      targetAudience: { locations: ["Jaipur"] },
      advertiserId: "act_123456789"
    });
    assert.ok(cycleResult.status === "awaiting_approval" || cycleResult.status === "launched");
    console.log("  ✓ Orchestrator (full cycle)");

    console.log("\n✅ All Meta Ads Service tests passed!");

  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test().catch(e => { console.error(e); process.exit(1); });
