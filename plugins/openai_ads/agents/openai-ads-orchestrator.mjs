/**
 * OpenAI Ads Orchestrator
 * Coordinates the 7-agent team for end-to-end campaign management
 */

import { OpenAIAdsStrategist } from "./openai-ads-strategist.mjs";
import { OpenAIAdsCopywriter } from "./openai-ads-copywriter.mjs";
import { OpenAIAdsCreativeDirector } from "./openai-ads-creative-director.mjs";
import { OpenAIAdsMediaBuyer } from "./openai-ads-media-buyer.mjs";
import { OpenAIAdsOptimizer } from "./openai-ads-optimizer.mjs";
import { OpenAIAdsAnalyst } from "./openai-ads-analyst.mjs";
import { OpenAIAdsAccountManager } from "./openai-ads-account-manager.mjs";

export class OpenAIAdsOrchestrator {
  constructor({ aiRuntime, modelRoute, openaiAdsClient, tenant, companyBrain, catalog, audit, eventBus, workflowEngine } = {}) {
    this.aiRuntime = aiRuntime;
    this.modelRoute = modelRoute;
    this.openaiAdsClient = openaiAdsClient;
    this.tenant = tenant;
    this.companyBrain = companyBrain;
    this.catalog = catalog;
    this.audit = audit;
    this.eventBus = eventBus;
    this.workflowEngine = workflowEngine;

    this.agents = {
      strategist: OpenAIAdsStrategist,
      copywriter: OpenAIAdsCopywriter,
      creativeDirector: OpenAIAdsCreativeDirector,
      mediaBuyer: OpenAIAdsMediaBuyer,
      optimizer: OpenAIAdsOptimizer,
      analyst: OpenAIAdsAnalyst,
      accountManager: OpenAIAdsAccountManager
    };
  }

  async runFullCycle({ advertiserId, objectives, budget, targetAudience, tenant, companyBrain, catalog }) {
    const context = { advertiserId, objectives, budget, targetAudience, tenant, companyBrain, catalog };

    // Phase 1: Strategy
    this.audit?.record({ action: "openai_ads.phase.start", phase: "strategy", advertiserId });
    const strategyBrief = await this.agents.strategist.execute({
      context, tenant, companyBrain, catalog, aiRuntime: this.aiRuntime, modelRoute: this.modelRoute
    });
    await this.eventBus?.emit({ type: "openai_ads.strategy.created", advertiserId, strategyBrief });

    // Phase 2: Copy
    this.audit?.record({ action: "openai_ads.phase.start", phase: "copy", advertiserId });
    const copyPackage = await this.agents.copywriter.execute({
      context: { ...context, strategyBrief, campaignId: "new", adGroupId: "new" },
      strategyBrief, companyBrain, tenant, aiRuntime: this.aiRuntime, modelRoute: this.modelRoute
    });
    await this.eventBus?.emit({ type: "openai_ads.copy.created", advertiserId, copyPackage });

    // Phase 3: Creative
    this.audit?.record({ action: "openai_ads.phase.start", phase: "creative", advertiserId });
    const creativePackage = await this.agents.creativeDirector.execute({
      context: { campaignId: "new", adGroupId: "new" },
      copyPackage, strategyBrief, tenant, catalog, aiRuntime: this.aiRuntime, modelRoute: this.modelRoute
    });
    await this.eventBus?.emit({ type: "openai_ads.creative.created", advertiserId, creativePackage });

    // Phase 4: Campaign Plan (build full plan)
    const campaignPlan = {
      strategyBriefId: strategyBrief.id ?? randomUUID(),
      advertiserId,
      campaigns: this.#buildCampaigns(strategyBrief, copyPackage, creativePackage),
      adGroups: this.#buildAdGroups(strategyBrief),
      creativeConcepts: creativePackage,
      budgetAllocation: strategyBrief.budget,
      biddingStrategy: strategyBrief.biddingStrategy,
      targeting: strategyBrief.targeting,
      schedule: strategyBrief.timeline,
      measurementPlan: strategyBrief.measurementPlan
    };

    await this.eventBus?.emit({ type: "openai_ads.campaign.plan.created", advertiserId, campaignPlan });

    // Phase 5: Approval workflow
    const workflow = await this.workflowEngine?.request({
      tenantId: this.tenant.id,
      name: "Approve OpenAI Ads Campaign Launch",
      capability: "openai_ads.campaign.launch",
      risk: "high",
      input: { advertiserId, campaignPlan },
      preview: { campaigns: campaignPlan.campaigns.length, adGroups: campaignPlan.adGroups.length, budget: budget },
      evidence: ["Strategy brief", "Copy package", "Creative package", "Budget plan"],
      expectedEffect: "Launch OpenAI Ads campaigns in PAUSED state for review",
      idempotencyKey: `openai-ads-launch:${advertiserId}:${Date.now()}`
    });

    if (workflow?.status === "awaiting-approval") {
      await this.eventBus?.emit({ type: "openai_ads.approval.requested", workflowId: workflow.id, advertiserId });
      return { status: "awaiting_approval", workflowId: workflow.id, strategyBrief, copyPackage, creativePackage, campaignPlan };
    }

    // If auto-approved (low risk), proceed to launch
    return this.launchCampaigns({ advertiserId, campaignPlan });
  }

  async launchCampaigns({ advertiserId, campaignPlan }) {
    this.audit?.record({ action: "openai_ads.phase.start", phase: "launch", advertiserId });
    const results = await this.agents.mediaBuyer.execute({
      context: { advertiserId },
      campaignPlan,
      openaiAdsClient: this.openaiAdsClient,
      tenant: this.tenant,
      audit: this.audit
    });

    await this.eventBus?.emit({ type: "openai_ads.campaigns.launched", advertiserId, results });
    return { status: "launched", results };
  }

  async runOptimizationCycle({ advertiserId, campaignId }) {
    const optimization = await this.agents.optimizer.execute({
      context: { advertiserId, campaignId },
      openaiAdsClient: this.openaiAdsClient,
      tenant: this.tenant,
      companyBrain: this.companyBrain,
      audit: this.audit,
      aiRuntime: this.aiRuntime,
      modelRoute: this.modelRoute
    });

    await this.eventBus?.emit({ type: "openai_ads.optimization.completed", advertiserId, campaignId, optimization });
    return optimization;
  }

  async runAnalysisCycle({ advertiserId, period = "last_30_days" }) {
    const analysis = await this.agents.analyst.execute({
      context: { advertiserId, period },
      openaiAdsClient: this.openaiAdsClient,
      tenant: this.tenant,
      companyBrain: this.companyBrain,
      aiRuntime: this.aiRuntime,
      modelRoute: this.modelRoute
    });

    const clientMessage = await this.agents.accountManager.execute({
      context: { advertiserId },
      analystReport: analysis,
      optimizerDecisions: {},
      tenant: this.tenant,
      aiRuntime: this.aiRuntime,
      modelRoute: this.modelRoute
    });

    await this.eventBus?.emit({ type: "openai_ads.report.completed", advertiserId, analysis, clientMessage });
    return { analysis, clientMessage };
  }

  #buildCampaigns(strategyBrief, copyPackage, creativePackage) {
    // Build campaign structure from strategy
    return (strategyBrief.campaigns ?? []).map((c, i) => ({
      id: `campaign-${i}`,
      name: c.name ?? `Campaign ${i + 1}`,
      objective: c.objective ?? "conversions",
      budgetType: c.budgetType ?? "daily",
      dailyBudget: c.dailyBudget,
      lifetimeBudget: c.lifetimeBudget,
      startTime: c.startTime,
      endTime: c.endTime,
      status: "PAUSED"
    }));
  }

  #buildAdGroups(strategyBrief) {
    return (strategyBrief.adGroups ?? []).map((ag, i) => ({
      id: `adgroup-${i}`,
      campaignId: ag.campaignId ?? `campaign-${Math.floor(i / 3)}`,
      name: ag.name ?? `Ad Group ${i + 1}`,
      bidType: ag.bidType ?? "cpc",
      bidAmount: ag.bidAmount,
      targeting: ag.targeting ?? {}
    }));
  }
}

import { randomUUID } from "node:crypto";
