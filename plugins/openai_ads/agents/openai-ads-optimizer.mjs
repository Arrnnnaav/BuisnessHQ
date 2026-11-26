/**
 * OpenAI Ads Optimizer
 * Analyzes performance and recommends optimizations
 */

export const OpenAIAdsOptimizer = {
  id: "openai-ads-optimizer",
  name: "OpenAI Ads Optimizer",
  role: "optimizer",
  capabilities: ["openai_ads.optimize", "openai_ads.budget.change"],
  description: "Analyzes campaign performance and recommends budget, bid, and targeting optimizations",

  async execute({ context, openaiAdsClient, tenant, companyBrain, audit, aiRuntime, modelRoute }) {
    const { advertiserId, campaignId, dateRange = "last_7_days" } = context;

    // Fetch current performance
    const insights = await openaiAdsClient.getInsights(advertiserId, {
      level: "campaign",
      fields: "spend,impressions,clicks,ctr,cpc,cpm,conversions,cost_per_conversion,roas",
      dateRange,
      breakdowns: "age,gender,placement",
      limit: 100
    });

    const campaignData = insights.data?.find(c => c.campaign_id === campaignId);
    if (!campaignData) throw new Error("Campaign not found in insights");

    // Fetch ad group level
    const adGroupInsights = await openaiAdsClient.getInsights(advertiserId, {
      level: "ad_group",
      fields: "spend,impressions,clicks,ctr,cpc,conversions,cost_per_conversion",
      dateRange,
      limit: 100
    });

    const prompt = `
You are an expert OpenAI Ads Optimizer. Analyze performance and recommend optimizations.

CAMPAIGN PERFORMANCE:
${JSON.stringify(campaignData, null, 2)}

AD GROUP PERFORMANCE:
${JSON.stringify(adGroupInsights.data ?? [], null, 2)}

BUSINESS CONTEXT:
- Company: ${tenant.profile?.businessName}
- Verified Services: ${(await import("../core/company_brain/engine.mjs")).CompanyBrain?.list?.() ?? []}

OPTIMIZATION RULES:
1. Pause ad groups with CPA > 2x target
2. Increase budget on ad groups with ROAS > 3x and room to scale
2. Adjust bids: increase for high CVR, decrease for high CPA
3. Refine targeting: exclude poor-performing demographics/placements
4. Test new creative for ad groups with CTR < 0.5%
5. Budget changes max 20% per day per ad group
6. Never recommend unverified claims or pricing

OUTPUT OPTIMIZATION DECISIONS:
For each recommendation: action, target (campaign/ad_group), parameter, current_value, recommended_value, rationale, confidence (0-1), expected_impact

Return as JSON matching the OptimizationDecision contract.
`;

    const result = await aiRuntime.generate({
      route: modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.2
    });

    const decisions = JSON.parse(result.text);

    // Apply low-risk optimizations automatically, flag high-risk for approval
    const applied = [];
    for (const decision of decisions.decisions ?? []) {
      if (decision.confidence > 0.8 && decision.expectedImpact?.risk === "low") {
        try {
          if (decision.target === "ad_group" && decision.parameter === "bid_amount") {
            await openaiAdsClient.updateAdGroup(advertiserId, campaignId, decision.adGroupId, { bid_amount: decision.recommendedValue });
            applied.push({ ...decision, status: "applied" });
          } else if (decision.target === "ad_group" && decision.parameter === "status") {
            await openaiAdsClient.updateAdGroup(advertiserId, campaignId, decision.adGroupId, { status: decision.recommendedValue });
            applied.push({ ...decision, status: "applied" });
          }
        } catch (e) {
          applied.push({ ...decision, status: "failed", error: e.message });
        }
      }
    }

    audit?.record({
      action: "openai_ads.optimization.run",
      advertiserId,
      campaignId,
      decisionsCount: decisions.decisions?.length ?? 0,
      appliedCount: applied.filter(a => a.status === "applied").length
    });

    return { decisions: decisions.decisions ?? [], applied };
  }
};
