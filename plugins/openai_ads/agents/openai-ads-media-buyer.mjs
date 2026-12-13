/**
 * OpenAI Ads Media Buyer
 * Builds and executes campaign structure on the OpenAI Ads platform
 */

export const OpenAIAdsMediaBuyer = {
  id: "openai-ads-media-buyer",
  name: "OpenAI Ads Media Buyer",
  role: "media_buyer",
  capabilities: ["openai_ads.campaign.plan", "openai_ads.campaign.create"],
  description: "Builds campaign structure, ad groups, and launches on ads.openai.com",

  async execute({ context, campaignPlan, openaiAdsClient, tenant, audit }) {
    const { advertiserId, campaigns, adGroups, creativeConcepts, budgetAllocation, biddingStrategy, targeting, schedule } = campaignPlan;

    const results = {
      campaigns: [],
      adGroups: [],
      errors: []
    };

    // Create campaigns
    for (const campaign of campaigns) {
      try {
        const created = await openaiAdsClient.createCampaign(advertiserId, {
          name: campaign.name,
          objective: campaign.objective,
          budget_type: campaign.budgetType ?? "daily",
          daily_budget: campaign.dailyBudget,
          lifetime_budget: campaign.lifetimeBudget,
          start_time: campaign.startTime ?? schedule?.start,
          end_time: campaign.endTime ?? schedule?.end,
          status: "PAUSED" // Always start paused for approval
        });

        results.campaigns.push({
          ...campaign,
          platformId: created.id,
          status: created.status
        });

        // Create ad groups for this campaign
        const campaignAdGroups = adGroups.filter(ag => ag.campaignId === campaign.id);
        for (const adGroup of campaignAdGroups) {
          try {
            const agCreated = await openaiAdsClient.createAdGroup(advertiserId, created.id, {
              name: adGroup.name,
              bid_type: adGroup.bidType ?? biddingStrategy?.type ?? "cpc",
              bid_amount: adGroup.bidAmount ?? biddingStrategy?.amount,
              targeting: { ...targeting, ...adGroup.targeting },
              status: "PAUSED"
            });

            results.adGroups.push({
              ...adGroup,
              platformId: agCreated.id,
              campaignPlatformId: created.id,
              status: agCreated.status
            });
          } catch (agError) {
            results.errors.push({ type: "ad_group", campaignId: campaign.id, adGroupId: adGroup.id, error: agError.message });
          }
        }

      } catch (campaignError) {
        results.errors.push({ type: "campaign", campaignId: campaign.id, error: campaignError.message });
      }
    }

    // Audit log
    audit?.record({
      action: "openai_ads.campaigns.created",
      advertiserId,
      campaignsCreated: results.campaigns.length,
      adGroupsCreated: results.adGroups.length,
      errors: results.errors.length
    });

    return results;
  }
};
