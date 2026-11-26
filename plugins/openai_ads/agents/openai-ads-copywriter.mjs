/**
 * OpenAI Ads Copywriter
 * Creates ad copy for conversational ad formats in ChatGPT
 */

export const OpenAIAdsCopywriter = {
  id: "openai-ads-copywriter",
  name: "OpenAI Ads Copywriter",
  role: "copywriter",
  capabilities: ["openai_ads.copy"],
  description: "Writes compelling conversational ad copy for ChatGPT ad placements",

  async execute({ context, strategyBrief, companyBrain, tenant, aiRuntime, modelRoute }) {
    const { campaignId, adGroupId, targeting, conversationContexts } = context;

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
${companyBrain.list({ status: "verified" }).map(f => `- ${f.key}: ${f.value}`).join("\n")}

CREATE A COPY PACKAGE WITH:
1. 5-8 headline variations
2. 5-8 description variations
3. 5-8 conversation starter prompts
4. 3-5 CTA variations
5. Tone guidelines (professional, helpful, trustworthy)
6. Compliance notes (no medical claims, no financial guarantees, etc.)

Return as JSON matching the CopyPackage contract.
`;

    const result = await aiRuntime.generate({
      route: modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.4
    });

    return JSON.parse(result.text);
  }
};
