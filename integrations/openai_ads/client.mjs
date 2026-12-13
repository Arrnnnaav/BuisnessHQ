// Official Advertiser API: https://developers.openai.com/ads/api-reference/authentication
const writesDisabled = () => { throw Object.assign(new Error("OpenAI Ads campaign writes are unavailable in this preview."), { code: "ads.writes_disabled" }); };

export class OpenAIAdsClient {
  constructor({ accessToken, fetchImpl = fetch, apiBase = "https://api.ads.openai.com/v1" } = {}) {
    if (typeof accessToken !== "string" || !accessToken.trim()) throw new Error("An OpenAI Ads API key is required");
    this.accessToken = accessToken;
    this.fetch = fetchImpl;
    this.baseUrl = apiBase;
  }

  async get(path, params = {}) {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(params)) if (value != null) url.searchParams.set(key, String(value));
    const response = await this.fetch(url.href, { headers: { authorization: `Bearer ${this.accessToken}`, accept: "application/json" }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Object.assign(new Error(`OpenAI Ads request failed (${response.status})`), { status: response.status });
    return response.json();
  }

  getAdAccount() { return this.get("/ad_account"); }
  async getAdvertisers() { return { advertisers: [await this.getAdAccount()] }; }
  async getCampaigns(_accountId, { limit = 100, status } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error("Campaign limit must be 1–500");
    const result = await this.get("/campaigns", { limit });
    return status ? { ...result, data: (result.data ?? []).filter((item) => item.status === status) } : result;
  }
  async getCampaign(_accountId, campaignId) {
    if (!/^cmpn_[a-zA-Z0-9_-]+$/.test(campaignId)) throw new Error("Invalid campaign ID");
    return this.get(`/campaigns/${campaignId}`);
  }

  async createCampaign() { return writesDisabled(); }
  async updateCampaign() { return writesDisabled(); }
  async deleteCampaign() { return writesDisabled(); }
  async createAdGroup() { return writesDisabled(); }
  async updateAdGroup() { return writesDisabled(); }
  async createAd() { return writesDisabled(); }
  async updateAd() { return writesDisabled(); }
  async uploadCreative() { return writesDisabled(); }
  async createAudience() { return writesDisabled(); }
}
