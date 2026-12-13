import { randomUUID } from "node:crypto";
import { createStorageFactory } from "../../../core/storage/index.mjs";
import { OpenAIAdsClient } from "../../../integrations/openai_ads/client.mjs";

const factory = createStorageFactory();

export class OpenAIAdsService {
  constructor({ vault, audit, eventBus, workflowEngine, tenants, aiRuntime, modelRoute, companyBrain } = {}) {
    this.vault = vault;
    this.audit = audit;
    this.eventBus = eventBus;
    this.workflowEngine = workflowEngine;
    this.tenants = tenants;
    this.aiRuntime = aiRuntime;
    this.modelRoute = modelRoute;
    this.companyBrain = companyBrain;
    this.clients = new Map(); // tenantId -> OpenAIAdsClient
  }

  async getClient(tenantId) {
    if (this.clients.has(tenantId)) return this.clients.get(tenantId);

    const tenant = await this.tenants.get({ id: tenantId });
    const openaiAdsConfig = JSON.parse(this.vault.get(tenantId, "openai_ads") ?? "null");
    if (!openaiAdsConfig?.accessToken) throw new Error("OpenAI Ads not connected for this tenant");

    const client = new OpenAIAdsClient({ accessToken: openaiAdsConfig.accessToken });
    this.clients.set(tenantId, client);
    return client;
  }

  // ==================== STRATEGIST ====================
  async runStrategist({ tenantId, objectives, targetAudience, budget, constraints }) {
    const tenant = await this.tenants.get({ id: tenantId });
    const brain = await this.companyBrain.get(tenantId);
    const brainFacts = brain.list({ status: "verified" });
    const verifiedServices = (tenant.catalog ?? []).filter(c => c.active && c.price && c.cost);

    const prompt = `
You are an expert OpenAI Ads Strategist. Create a comprehensive advertising strategy for the OpenAI Ads platform (ads.openai.com), which places ads within ChatGPT conversations.

BUSINESS CONTEXT:
- Company: ${tenant.profile?.businessName}
- Industry: ${tenant.profile?.industry}
- Location: ${tenant.profile?.city}, ${tenant.profile?.state}
- Verified Services: ${verifiedServices.map(s => `${s.name} (${s.price} ${s.currency})`).join(", ")}
- Business Goals: ${objectives?.join(", ")}
- Target Audience: ${JSON.stringify(targetAudience)}
- Budget: ${JSON.stringify(budget)}
- Constraints: ${JSON.stringify(constraints)}

COMPANY BRAIN FACTS:
${brainFacts.map(f => `- ${f.key}: ${f.value} [${f.status}]`).join("\n")}

OPEN AI ADS PLATFORM CONTEXT:
- Platform: OpenAI Ads (ads.openai.com) - ads appear in ChatGPT conversations
- Ad Formats: Conversational ads, sponsored responses, carousel ads, native text
- Targeting: Intent-based, conversation context, user interests, demographics
- Unique: Ads appear as part of AI responses, not traditional display

OUTPUT A STRATEGY BRIEF WITH:
1. Recommended campaign objectives (brand_awareness, traffic, conversions, lead_generation)
2. Target audience segments with conversation context targeting
3. Budget allocation across funnel stages
4. Creative strategy for conversational format
5. Conversation contexts to target (e.g., "shopping advice", "product comparison", "local services")
6. KPI targets and measurement approach
7. Timeline and milestones
8. Risk assessment and mitigation

Return as JSON with fields: objectives, audienceSegments, budgetAllocation, creativeStrategy, conversationContexts, kpis, timeline, risks.
`;

    const result = await this.aiRuntime.generate({
      route: this.modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.3
    });

    const strategyBrief = JSON.parse(result.text);
    strategyBrief.id = randomUUID();
    strategyBrief.tenantId = tenantId;
    strategyBrief.createdAt = new Date().toISOString();

    this.audit?.record({ action: "openai_ads.strategy.created", tenantId, strategyBriefId: strategyBrief.id });
    await this.eventBus?.emit({ type: "openai_ads.strategy.created", tenantId, strategyBrief });

    return strategyBrief;
  }

  // ==================== COPYWRITER ====================
  async runCopywriter({ tenantId, strategyBrief, campaignId, adGroupId, targeting, conversationContexts }) {
    const tenant = await this.tenants.get({ id: tenantId });
    const brain = await this.companyBrain.get(tenantId);
    const brainFacts = brain.list({ status: "verified" });

    const prompt = `
You are an expert Copywriter for OpenAI Ads. Create ad copy for conversational ads that appear within ChatGPT responses.

STRATEGY BRIEF:
${JSON.stringify(strategyBrief, null, 2)}

CAMPAIGN CONTEXT:
- Campaign ID: ${campaignId}
- Ad Group ID: ${adGroupId}
- Targeting: ${JSON.stringify(targeting)}
- Conversation Contexts: ${conversationContexts?.join(", ")}

OPEN AI ADS COPY REQUIREMENTS:
1. Conversational tone - ads appear as part of ChatGPT responses
2. Headlines: 25-40 chars (appear as suggested responses)
3. Descriptions: 50-150 chars (expand on the suggestion)
4. Conversation Starters: 30-60 chars (prompts users to engage)
4. CTAs: 15-25 chars (clear action)
5. Must feel native to chat interface
6. No clickbait, no false claims, compliant with ad policies
7. Leverage verified business facts only

VERIFIED COMPANY FACTS:
${brainFacts.map(f => `- ${f.key}: ${f.value}`).join("\n")}

CREATE A COPY PACKAGE WITH:
1. 5-8 headline variations
2. 5-8 description variations
3. 5-8 conversation starter prompts
4. 3-5 CTA variations
5. Tone guidelines (professional, helpful, trustworthy)
6. Compliance notes (no medical claims, no financial guarantees, etc.)

Return as JSON with fields: headlines, descriptions, conversationStarters, ctas, toneGuidelines, complianceNotes.
`;

    const result = await this.aiRuntime.generate({
      route: this.modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.4
    });

    const copyPackage = JSON.parse(result.text);
    copyPackage.id = randomUUID();
    copyPackage.tenantId = tenantId;
    copyPackage.campaignId = campaignId;
    copyPackage.adGroupId = adGroupId;
    copyPackage.createdAt = new Date().toISOString();

    this.audit?.record({ action: "openai_ads.copy.created", tenantId, copyPackageId: copyPackage.id });
    await this.eventBus?.emit({ type: "openai_ads.copy.created", tenantId, copyPackage });

    return copyPackage;
  }

  // ==================== CREATIVE DIRECTOR ====================
  async runCreativeDirector({ tenantId, strategyBrief, copyPackage }) {
    const tenant = await this.tenants.get({ id: tenantId });

    const prompt = `
You are the Creative Director for OpenAI Ads. Create a creative package for carousel/image ads.

STRATEGY BRIEF:
${JSON.stringify(strategyBrief, null, 2)}

COPY PACKAGE:
${JSON.stringify(copyPackage, null, 2)}

CATALOG PRODUCTS (verified):
${(tenant.catalog ?? []).filter(c => c.active).map(c => `- ${c.name}: ${c.description} [Price: ${c.price} ${c.currency}, Images: ${c.images?.length ?? 0}]`).join("\n")}

BRAND: ${tenant.profile?.businessName} (${tenant.profile?.industry})
Brand Voice: ${JSON.stringify(tenant.profile?.brandVoice)}

CREATIVE REQUIREMENTS:
1. Carousel cards (3-5 cards): image + headline + description + CTA
2. Single image ads: primary + alt text
3. Format specs: 1080x1080 (square), 1080x1920 (story), 1200x628 (link)
4. Visual style: consistent with brand, professional photography
5. Each card must have verified claims only
6. Include product/service images from catalog where available

CREATE A CREATIVE PACKAGE WITH:
1. Asset list with specifications
2. Format specs per placement
3. Brand guidelines adherence notes
4. Creative rationale linking to strategy
5. Production notes for designer

Return as JSON with fields: assets, formatSpecs, brandGuidelines, creativeRationale, productionNotes.
`;

    const result = await this.aiRuntime.generate({
      route: this.modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.3
    });

    const creativePackage = JSON.parse(result.text);
    creativePackage.id = randomUUID();
    creativePackage.tenantId = tenantId;
    creativePackage.createdAt = new Date().toISOString();

    this.audit?.record({ action: "openai_ads.creative.created", tenantId, creativePackageId: creativePackage.id });
    await this.eventBus?.emit({ type: "openai_ads.creative.created", tenantId, creativePackage });

    return creativePackage;
  }

  // ==================== MEDIA BUYER ====================
  async runMediaBuyer() {
    throw Object.assign(new Error("Ads campaign execution is unavailable in the planning preview."), { code: "ads.writes_disabled" });
  }

  // ==================== OPTIMIZER ====================
  async runOptimizer({ tenantId, advertiserId, campaignId, client }) {
    // Fetch current performance
    const insights = await client.getInsights(advertiserId, {
      level: "campaign",
      fields: ["spend","impressions","clicks","ctr","cpc","cpm","conversions","cost_per_conversion","roas"],
      dateRange: "last_7_days",
      breakdowns: "age,gender,placement",
      limit: 100
    });

    const campaignData = insights.data?.find(c => c.campaign_id === campaignId);
    if (!campaignData) throw new Error("Campaign not found in insights");

    const adGroupInsights = await client.getInsights(advertiserId, {
      level: "ad_group",
      fields: ["spend","impressions","clicks","ctr","cpc","conversions","cost_per_conversion"],
      dateRange: "last_7_days",
      limit: 100
    });

    const tenant = await this.tenants.get({ id: tenantId });
    const brain = await this.companyBrain.get(tenantId);
    const brainFacts = brain.list({ status: "verified" });

    const prompt = `
You are an expert OpenAI Ads Optimizer. Analyze performance and recommend optimizations.

CAMPAIGN PERFORMANCE:
${JSON.stringify(campaignData, null, 2)}

AD GROUP PERFORMANCE:
${JSON.stringify(adGroupInsights.data ?? [], null, 2)}

BUSINESS CONTEXT:
- Company: ${tenant.profile?.businessName}
- Verified Services: ${(tenant.catalog ?? []).filter(c => c.active).map(c => `${c.name} (${c.price} ${c.currency})`).join(", ")}

OPTIMIZATION RULES:
1. Pause ad groups with CPA > 2x target CPA
2. Increase budget on ad groups with ROAS > 3x and room to scale (max +20%/day)
3. Adjust bids: increase for high CVR, decrease for high CPA
4. Refine targeting: exclude poor-performing demographics/placements
5. Test new creative for ad groups with CTR < 0.5%
6. Budget changes max 20% per day per ad group
7. Never recommend unverified claims or pricing

OUTPUT OPTIMIZATION DECISIONS:
For each: action, target (campaign/ad_group), parameter, current_value, recommended_value, rationale, confidence (0-1), expected_impact

Return as JSON with decisions array.
`;

    const result = await this.aiRuntime.generate({
      route: this.modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.2
    });

    const decisions = JSON.parse(result.text);
    const applied = [];

    // Preview optimizations remain recommendations, even when the model labels them low risk.

    this.audit?.record({
      action: "openai_ads.optimization.run",
      tenantId,
      advertiserId,
      campaignId,
      decisionsCount: decisions.decisions?.length ?? 0,
      appliedCount: applied.filter(a => a.status === "applied").length
    });

    return { decisions: decisions.decisions ?? [], applied };
  }

  // ==================== ANALYST ====================
  async runAnalyst({ tenantId, advertiserId, client, period = "last_30_days" }) {
    const tenant = await this.tenants.get({ id: tenantId });
    const brain = await this.companyBrain.get(tenantId);
    const brainFacts = brain.list({ status: "verified" });

    const [campaignInsights, adGroupInsights, billing, realtime] = await Promise.all([
      client.getInsights(advertiserId, { level: "campaign", dateRange: period }),
      client.getInsights(advertiserId, { level: "ad_group", dateRange: period }),
      client.getBillingSummary(advertiserId, period),
      client.getRealtimeInsights(advertiserId, null).catch(() => ({}))
    ]);

    const prompt = `
You are an expert Analyst for OpenAI Ads. Create an attribution analysis and performance report.

CAMPAIGN INSIGHTS:
${JSON.stringify(campaignInsights.data ?? [], null, 2)}

AD GROUP INSIGHTS:
${JSON.stringify(adGroupInsights.data ?? [], null, 2)}

BILLING SUMMARY:
${JSON.stringify(billing, null, 2)}

REALTIME:
${JSON.stringify(realtime, null, 2)}

BUSINESS CONTEXT:
- Company: ${tenant.profile?.businessName}
- Industry: ${tenant.profile?.industry}
- Location: ${tenant.profile?.city}, ${tenant.profile?.state}

ATTRIBUTION ANALYSIS FOR CHATGPT ADS:
1. Conversation-to-conversion paths (user sees ad -> asks follow-up -> converts)
2. Multi-touch attribution across conversation contexts
3. Time-to-conversion from ad exposure
4. Assisted conversions from brand awareness campaigns
4. Creative performance by conversation context

REPORT MUST INCLUDE:
1. Executive summary (spend, conversions, ROAS, CPA)
2. Campaign breakdown with performance tiers
3. Attribution insights (conversation paths, assisted conversions)
4. Audience insights (who converts, from which contexts)
5. Creative performance (which copy/creative drives results)
6. Budget efficiency (waste, opportunities)
7. Actionable recommendations (3-5 prioritized)
8. Next period forecast

Return as JSON with AttributionSnapshot and PerformanceReport fields.
`;

    const result = await this.aiRuntime.generate({
      route: this.modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.2
    });

    const report = JSON.parse(result.text);
    report.id = randomUUID();
    report.tenantId = tenantId;
    report.advertiserId = advertiserId;
    report.period = period;
    report.createdAt = new Date().toISOString();

    this.audit?.record({ action: "openai_ads.report.generated", tenantId, advertiserId, reportId: report.id });
    await this.eventBus?.emit({ type: "openai_ads.report.generated", tenantId, report });

    return report;
  }

  // ==================== ACCOUNT MANAGER ====================
  async runAccountManager({ tenantId, advertiserId, analystReport, optimizerDecisions }) {
    const tenant = await this.tenants.get({ id: tenantId });

    const prompt = `
You are the Account Manager for OpenAI Ads. Prepare client communication.

ANALYST REPORT:
${JSON.stringify(analystReport, null, 2)}

OPTIMIZER DECISIONS:
${JSON.stringify(optimizerDecisions, null, 2)}

CLIENT CONTEXT:
- Company: ${tenant.profile?.businessName}
- Owner: ${tenant.profile?.email}
- Communication Type: weekly_update

COMMUNICATION REQUIREMENTS:
1. Executive summary (2-3 sentences)
2. Key wins this period
3. Areas of concern (honest, with mitigation)
4. Actions taken (optimizations applied)
5. Recommendations requiring owner input
6. Next week's focus
7. Budget pacing status
8. Clear call-to-action if approval needed

TONE: Professional, transparent, business-focused. No jargon without explanation.
FORMAT: { type, subject, body, actionRequired, attachments }

Return as JSON.
`;

    const result = await this.aiRuntime.generate({
      route: this.modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.3
    });

    const message = JSON.parse(result.text);
    message.id = randomUUID();
    message.tenantId = tenantId;
    message.advertiserId = advertiserId;
    message.createdAt = new Date().toISOString();

    this.audit?.record({ action: "openai_ads.client_message", tenantId, messageId: message.id });
    await this.eventBus?.emit({ type: "openai_ads.client_message", tenantId, message });

    return message;
  }

  // ==================== ORCHESTRATOR ====================
  async runFullCycle({ tenantId, objectives, budget, targetAudience, advertiserId }) {
    const tenant = await this.tenants.get({ id: tenantId });
    const brain = await this.companyBrain.get(tenantId);
    const catalog = tenant.catalog ?? [];
    const client = await this.getClient(tenantId);

    // Phase 1: Strategy
    this.audit?.record({ action: "openai_ads.phase.start", phase: "strategy", tenantId });
    const strategyBrief = await this.runStrategist({ tenantId, objectives, targetAudience, budget });
    await this.eventBus?.emit({ type: "openai_ads.strategy.created", tenantId, strategyBrief });

    // Phase 2: Copy
    this.audit?.record({ action: "openai_ads.phase.start", phase: "copy", tenantId });
    const copyPackage = await this.runCopywriter({
      tenantId, strategyBrief, campaignId: "new", adGroupId: "new",
      targeting: strategyBrief.targeting, conversationContexts: strategyBrief.conversationContexts
    });
    await this.eventBus?.emit({ type: "openai_ads.copy.created", tenantId, copyPackage });

    // Phase 3: Creative
    this.audit?.record({ action: "openai_ads.phase.start", phase: "creative", tenantId });
    const creativePackage = await this.runCreativeDirector({ tenantId, strategyBrief, copyPackage, catalog });
    await this.eventBus?.emit({ type: "openai_ads.creative.created", tenantId, creativePackage });

    // Phase 4: Campaign Plan
    const campaignPlan = {
      advertiserId,
      campaigns: this.#buildCampaigns(strategyBrief),
      adGroups: this.#buildAdGroups(strategyBrief),
      creativeConcepts: creativePackage,
      budgetAllocation: strategyBrief.budgetAllocation,
      biddingStrategy: strategyBrief.biddingStrategy,
      targeting: strategyBrief.targeting,
      schedule: strategyBrief.timeline,
      measurementPlan: strategyBrief.measurementPlan
    };

    await this.eventBus?.emit({ type: "openai_ads.campaign.plan.created", tenantId, campaignPlan });

    // Phase 5: Approval workflow
    const workflow = await this.workflowEngine.request({
      tenantId,
      name: "Approve OpenAI Ads Campaign Launch",
      capability: "openai_ads.campaign.launch",
      risk: "high",
      input: { advertiserId, campaignPlan },
      preview: { campaigns: campaignPlan.campaigns.length, adGroups: campaignPlan.adGroups.length, budget },
      evidence: ["Strategy brief", "Copy package", "Creative package", "Budget plan"],
      expectedEffect: "Review the OpenAI Ads campaign plan; provider execution is unavailable in this preview",
      idempotencyKey: `openai-ads-launch:${advertiserId}:${Date.now()}`
    });

    if (workflow.status === "awaiting-approval") {
      await this.eventBus?.emit({ type: "openai_ads.approval.requested", workflowId: workflow.id, tenantId });
      return { status: "awaiting_approval", workflowId: workflow.id, strategyBrief, copyPackage, creativePackage, campaignPlan };
    }

    return { status: workflow.status === "blocked" ? "blocked" : "planned", workflowId: workflow.id, strategyBrief, copyPackage, creativePackage, campaignPlan };
  }

  async runOptimizationCycle({ tenantId, advertiserId, campaignId }) {
    const client = await this.getClient(tenantId);
    return this.runOptimizer({ tenantId, advertiserId, campaignId, client });
  }

  async runAnalysisCycle({ tenantId, advertiserId, period = "last_30_days" }) {
    const client = await this.getClient(tenantId);
    const report = await this.runAnalyst({ tenantId, advertiserId, client, period });
    const message = await this.runAccountManager({ tenantId, advertiserId, analystReport: report, optimizerDecisions: {} });
    return { report, message };
  }

  #buildCampaigns(strategyBrief) {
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
