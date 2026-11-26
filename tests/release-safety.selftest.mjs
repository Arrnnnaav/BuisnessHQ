import assert from "node:assert/strict";
import { MetaClient } from "../integrations/meta/client.mjs";
import { OpenAIAdsClient } from "../integrations/openai_ads/client.mjs";
import { MetaAdsService } from "../plugins/meta-ads-team/services/meta-ads-service.mjs";
import { OpenAIAdsService } from "../plugins/openai_ads/services/openai-ads-service.mjs";

let providerCalls = 0;
const fetchImpl = async () => { providerCalls += 1; throw new Error("A preview must not write to a provider"); };
const meta = new MetaClient({ accessToken: "test", fetchImpl });
const openai = new OpenAIAdsClient({ accessToken: "test", fetchImpl });
for (const write of [
  () => meta.createCampaign("account", {}),
  () => meta.updateCampaign("campaign", { status: "ACTIVE" }),
  () => meta.createAdCreative("account", {}),
  () => openai.createCampaign("account", {}),
  () => openai.updateAdGroup("account", "campaign", "group", {}),
  () => openai.deleteCampaign("account", "campaign"),
]) await assert.rejects(write, { code: "ads.writes_disabled" });
assert.equal(providerCalls, 0);

for (const Service of [MetaAdsService, OpenAIAdsService]) {
  const prompts = [];
  const service = new Service({
    tenants: { get: async ({ id }) => ({ profile: { businessName: id }, catalog: [{ active: true, price: 100, cost: 50, name: `Private product ${id}` }] }) },
    companyBrain: { get: async () => ({ list: () => [] }) },
    aiRuntime: { generate: async ({ messages }) => { prompts.push(messages[0].content); return { text: JSON.stringify({ decisions: [
      { target: "ad_group", parameter: "bid_amount", recommendedValue: 999, confidence: 1, expectedImpact: { risk: "low" } },
      { target: "ad_group", parameter: "status", recommendedValue: "PAUSED", confidence: 1, expectedImpact: { risk: "low" } },
    ] }) }; } },
  });
  const client = {
    getInsights: async () => ({ data: [{ campaign_id: "campaign" }] }),
    updateAdGroup: fetchImpl,
    createCampaign: fetchImpl,
  };
  const optimization = await service.runOptimizer({ tenantId: "a", advertiserId: "account", campaignId: "campaign", client });
  assert.equal(optimization.decisions.length, 2);
  assert.deepEqual(optimization.applied, [], "Model confidence cannot authorize provider writes");
  await assert.rejects(() => service.runMediaBuyer({ client }), { code: "ads.writes_disabled" });

  prompts.length = 0;
  await Promise.all(["a", "b"].map((tenantId) => service.runStrategist({ tenantId })));
  assert.equal(prompts.length, 2);
  assert.ok(prompts.some((prompt) => prompt.includes("Private product a") && !prompt.includes("Private product b")));
  assert.ok(prompts.some((prompt) => prompt.includes("Private product b") && !prompt.includes("Private product a")));

  service.getClient = async () => client;
  service.runStrategist = async () => ({});
  service.runCopywriter = async () => ({});
  service.runCreativeDirector = async () => ({});
  for (const status of ["blocked", "completed", "awaiting-approval"]) {
    service.workflowEngine = { request: async () => ({ id: "approval", status }) };
    const result = await service.runFullCycle({ tenantId: "a", advertiserId: "account" });
    assert.equal(result.status, status === "awaiting-approval" ? "awaiting_approval" : status === "blocked" ? "blocked" : "planned");
  }
}
assert.equal(providerCalls, 0);
console.log("release safety self-test passed (preview write denial, blocked approvals, tenant catalog isolation)");
