/**
 * OpenAI Ads Creative Director
 * Oversees creative assets for carousel and image ads
 */

export const OpenAIAdsCreativeDirector = {
  id: "openai-ads-creative-director",
  name: "OpenAI Ads Creative Director",
  role: "creative",
  capabilities: ["openai_ads.creative"],
  description: "Directs creative asset creation for OpenAI Ads carousel and image formats",

  async execute({ context, copyPackage, strategyBrief, tenant, catalog, aiRuntime, modelRoute }) {
    const { campaignId, adGroupId } = context;

    const prompt = `
You are the Creative Director for OpenAI Ads. Create a creative package for carousel/image ads.

STRATEGY BRIEF:
${JSON.stringify(strategyBrief, null, 2)}

COPY PACKAGE:
${JSON.stringify(copyPackage, null, 2)}

CATALOG PRODUCTS (verified):
${catalog.filter(c => c.active).map(c => `- ${c.name}: ${c.description} [Price: ${c.price} ${c.currency}, Images: ${c.images?.length ?? 0}]`).join("\n")}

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

Return as JSON matching the CreativePackage contract.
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
