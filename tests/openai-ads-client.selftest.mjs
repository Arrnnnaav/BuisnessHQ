import assert from "node:assert/strict";
import { OpenAIAdsClient } from "../integrations/openai_ads/client.mjs";

const calls = [];
const client = new OpenAIAdsClient({ accessToken: "synthetic-ads-key", fetchImpl: async (url, options) => {
  calls.push({ url, authorization: options.headers.authorization });
  if (url.endsWith("/ad_account")) return Response.json({ id: "adacct_1", account_name: "Synthetic account", currency_code: "USD" });
  if (url.includes("/campaigns")) return Response.json({ object: "list", data: [{ id: "cmpn_1", name: "Test", status: "paused" }] });
  return Response.json({ error: "not found" }, { status: 404 });
} });

assert.deepEqual(await client.getAdvertisers(), { advertisers: [{ id: "adacct_1", account_name: "Synthetic account", currency_code: "USD" }] });
assert.deepEqual((await client.getCampaigns("adacct_1", { limit: 20 })).data.map((item) => item.id), ["cmpn_1"]);
assert.equal(calls[0].url, "https://api.ads.openai.com/v1/ad_account");
assert.equal(calls[1].url, "https://api.ads.openai.com/v1/campaigns?limit=20");
assert.ok(calls.every((call) => call.authorization === "Bearer synthetic-ads-key"));
await assert.rejects(() => client.getCampaigns("adacct_1", { limit: 1000 }), /1–500/);
await assert.rejects(() => client.getCampaign("adacct_1", "../../secret"), /Invalid campaign ID/);
await assert.rejects(() => client.createCampaign("adacct_1", {}), { code: "ads.writes_disabled" });
assert.equal(calls.length, 2, "rejected inputs and writes must not contact the provider");
console.log("OpenAI Ads client self-test passed (official read paths, scoped key, write denial)");
