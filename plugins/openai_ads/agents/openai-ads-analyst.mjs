/**
 * OpenAI Ads Analyst
 * Provides attribution analysis and performance reporting
 */

export const OpenAIAdsAnalyst = {
  id: "openai-ads-analyst",
  name: "OpenAI Ads Analyst",
  role: "analyst",
  capabilities: ["openai_ads.attribution", "openai_ads.report"],
  description: "Analyzes conversion attribution from ChatGPT conversations and generates performance reports",

  async execute({ context, openaiAdsClient, tenant, companyBrain, aiRuntime, modelRoute }) {
    const { advertiserId, period = "last_30_days", reportType = "full" } = context;

    // Fetch comprehensive data
    const [campaignInsights, adGroupInsights, billing, realtime] = await Promise.all([
      openaiAdsClient.getInsights(advertiserId, { level: "campaign", dateRange: period }),
      openaiAdsClient.getInsights(advertiserId, { level: "ad_group", dateRange: period }),
      openaiAdsClient.getBillingSummary(advertiserId, period),
      openaiAdsClient.getRealtimeInsights(advertiserId, null).catch(() => ({}))
    ]);

    // Attribution analysis (conversation paths)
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
5. Creative performance by conversation context

REPORT MUST INCLUDE:
1. Executive summary (spend, conversions, ROAS, CPA)
2. Campaign breakdown with performance tiers
3. Attribution insights (conversation paths, assisted conversions)
4. Audience insights (who converts, from which contexts)
5. Creative performance (which copy/creative drives results)
6. Budget efficiency (waste, opportunities)
7. Actionable recommendations (3-5 prioritized)
8. Next period forecast

Return as JSON with AttributionSnapshot and PerformanceReport contracts.
`;

    const result = await aiRuntime.generate({
      route: modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.2
    });

    return JSON.parse(result.text);
  }
};
