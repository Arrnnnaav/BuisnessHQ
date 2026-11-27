import assert from "node:assert/strict";
import { MetaOAuth } from "../integrations/meta/oauth.mjs";

const requests = [];
const oauth = new MetaOAuth({ fetchImpl: async (url, options) => {
  requests.push({ url, options });
  if (url.endsWith("/me/adaccounts")) return Response.json({ data: [{ id: "act_1" }] });
  if (url.endsWith("/me/accounts")) return Response.json({ data: [{ id: "page_1" }] });
  return Response.json({ access_token: requests.length === 1 ? "short-synthetic" : "long-synthetic", expires_in: 3600 });
} });
const authUrl = new URL(oauth.begin({ ownerId: "owner", clientId: "client", clientSecret: "secret", redirectUri: "https://example.test/callback" }));
assert.equal(authUrl.searchParams.get("scope"), "ads_read,pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,leads_retrieval");
const result = await oauth.exchange({ state: authUrl.searchParams.get("state"), code: "synthetic-code" });
assert.deepEqual(result.config.adAccountIds, ["act_1"]);
assert.deepEqual(result.config.pageIds, ["page_1"]);
assert.ok(requests.slice(2).every(({ url, options }) => !url.includes("access_token=") && options.headers.authorization === "Bearer long-synthetic"));
console.log("Meta OAuth self-test passed (ads and social scopes, no token in account URLs)");
