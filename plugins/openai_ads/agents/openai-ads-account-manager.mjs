/**
 * OpenAI Ads Account Manager
 * Manages client communication and strategic recommendations
 */

export const OpenAIAdsAccountManager = {
  id: "openai-ads-account-manager",
  name: "OpenAI Ads Account Manager",
  role: "account_manager",
  capabilities: ["openai_ads.client.thread", "openai_ads.report"],
  description: "Manages ongoing client relationship, communicates insights, and proposes strategic next steps",

  async execute({ context, analystReport, optimizerDecisions, tenant, aiRuntime, modelRoute }) {
    const { advertiserId, clientId, communicationType = "weekly_update" } = context;

    const prompt = `
You are the Account Manager for OpenAI Ads. Prepare client communication.

ANALYST REPORT:
${JSON.stringify(analystReport, null, 2)}

OPTIMIZER DECISIONS:
${JSON.stringify(optimizerDecisions, null, 2)}

CLIENT CONTEXT:
- Company: ${tenant.profile?.businessName}
- Owner: ${tenant.profile?.email}
- Communication Type: ${communicationType}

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
FORMAT: ClientMessage contract with type, subject, body, actionRequired, attachments.

Return as JSON matching ClientMessage contract.
`;

    const result = await aiRuntime.generate({
      route: modelRoute,
      apiKey: null,
      messages: [{ role: "system", content: prompt }],
      structured: true,
      temperature: 0.3
    });

    return JSON.parse(result.text);
  }
};
