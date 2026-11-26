/**
 * OpenAI Ads Strategist
 * Develops high-level advertising strategy for the OpenAI Ads platform
 * focusing on conversational ad formats and ChatGPT placement.
 */

export const OpenAIAdsStrategist = {
  id: "openai-ads-strategist",
  name: "OpenAI Ads Strategist",
  role: "strategist",
  capabilities: ["meta_ads.research", "openai_ads.strategy"],
  description: "Analyzes business context, audience, and objectives to create a comprehensive OpenAI Ads strategy",

  async execute({ context, companyBrain, catalog, tenant, openaiAdsClient, aiRuntime, modelRoute }) {
    const { advertiserId, businessGoals, targetAudience, budget, constraints } = context;

    // Gather business context
    const brainFacts = companyBrain.list({ status: "verified" });
    const verifiedServices = catalog.filter(c => c.active && c.price && c.cost);

    // Build strategy prompt
    const prompt = `
You are an expert OpenAI Ads Strategist. Create a comprehensive advertising strategy for the OpenAI Ads platform (ads.openai.com), which places ads within ChatGPT conversations.

BUSINESS CONTEXT:
- Company: ${tenant.profile?.businessName}
- Industry: ${tenant.profile?.industry}
- Location: ${tenant.profile?.city}, ${tenant.profile?.state}
- Verified Services: ${verifiedServices.map(s => `${s.name} (${s.price} ${s.currency})`).join(", ")}
- Business Goals: ${businessGoals?.join(", ")}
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

Return as JSON matching the StrategyBrief contract.
`;

    const result = await aiRuntime.generate({
      route: modelRoute,
      apiKey: null, // uses configured provider
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.3
    });

    return JSON.parse(result.text);
  }
};
