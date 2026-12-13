export class MetaClient {
  constructor({ accessToken, fetchImpl = fetch, apiVersion = "v21.0" } = {}) {
    this.accessToken = accessToken;
    this.fetch = fetchImpl;
    this.baseUrl = `https://graph.facebook.com/${apiVersion}`;
  }

  #headers() {
    return {
      "Authorization": `Bearer ${this.accessToken}`,
      "Content-Type": "application/json"
    };
  }

  // ---- Ad Accounts ----
  async getAdAccounts() {
    return this.get("/me/adaccounts", { fields: "id,name,account_status,currency,timezone_name,business" });
  }

  async getAdAccount(accountId, fields = "id,name,account_status,currency,timezone_name,business") {
    return this.get(`/${accountId}`, { fields });
  }

  // ---- Campaigns ----
  async getCampaigns(accountId, { fields = "id,name,objective,status,buying_type,daily_budget,lifetime_budget,start_time,stop_time,created_time,updated_time", limit = 100, status } = {}) {
    const params = new URLSearchParams({ fields, limit: String(limit) });
    if (status) params.set("filtering", JSON.stringify([{ field: "effective_status", operator: "IN", value: status }]));
    return this.get(`/${accountId}/campaigns`, params);
  }

  async createCampaign(accountId, campaignData) {
    return this.post(`/${accountId}/campaigns`, campaignData);
  }

  async updateCampaign(campaignId, updates) {
    return this.post(`/${campaignId}`, updates);
  }

  // ---- Ad Sets ----
  async getAdSets(accountId, { fields = "id,name,campaign_id,status,daily_budget,lifetime_budget,bid_amount,targeting,start_time,end_time", limit = 100 } = {}) {
    return this.get(`/${accountId}/adsets`, { fields, limit: String(limit) });
  }

  async createAdSet(accountId, adSetData) {
    return this.post(`/${accountId}/adsets`, adSetData);
  }

  async updateAdSet(adSetId, updates) {
    return this.post(`/${adSetId}`, updates);
  }

  // ---- Ads ----
  async getAds(accountId, { fields = "id,name,adset_id,campaign_id,status,creative,created_time,updated_time", limit = 100 } = {}) {
    return this.get(`/${accountId}/ads`, { fields, limit: String(limit) });
  }

  async createAd(accountId, adData) {
    return this.post(`/${accountId}/ads`, adData);
  }

  async updateAd(adId, updates) {
    return this.post(`/${adId}`, updates);
  }

  // ---- Insights ----
  async getInsights(accountId, { level = "campaign", fields = "spend,impressions,clicks,ctr,cpc,cpm,reach,frequency,actions", datePreset = "last_30d", breakdowns, limit = 100 } = {}) {
    const params = new URLSearchParams({ level, fields, date_preset: datePreset, limit: String(limit) });
    if (breakdowns) params.set("breakdowns", breakdowns);
    return this.get(`/${accountId}/insights`, params);
  }

  // ---- Pages ----
  async getPages() {
    return this.get("/me/accounts", { fields: "id,name,category,access_token,instagram_business_account" });
  }

  async getPage(pageId) {
    return this.get(`/${pageId}`, { fields: "id,name,category,instagram_business_account,access_token" });
  }

  // ---- Instagram ----
  async getInstagramAccounts(pageId) {
    return this.get(`/${pageId}`, { fields: "instagram_business_account" });
  }

  async getInstagramMedia(instagramId, { fields = "id,media_type,media_url,caption,timestamp,permalink,like_count,comments_count", limit = 50 } = {}) {
    return this.get(`/${instagramId}/media`, { fields, limit: String(limit) });
  }

  // ---- Lead Gen ----
  async getLeadgenForms(pageId) {
    return this.get(`/${pageId}/leadgen_forms`, { fields: "id,name,status,locale" });
  }

  async getLeads(formId, { fields = "id,created_time,ad_id,field_data", limit = 100 } = {}) {
    return this.get(`/${formId}/leads`, { fields, limit: String(limit) });
  }

  // ---- Creative ----
  async getAdCreatives(accountId, { fields = "id,name,object_story_spec,asset_feed_spec,body,image_url,video_id,thumbnail_url", limit = 100 } = {}) {
    return this.get(`/${accountId}/adcreatives`, { fields, limit: String(limit) });
  }

  async createAdCreative(accountId, creativeData) {
    return this.post(`/${accountId}/adcreatives`, creativeData);
  }

  // ---- Custom Audiences ----
  async getCustomAudiences(accountId, { fields = "id,name,delivery_status,approximate_count,time_created", limit = 100 } = {}) {
    return this.get(`/${accountId}/customaudiences`, { fields, limit: String(limit) });
  }

  // ---- Generic HTTP ----
  async get(path, params = {}) {
    const url = `${this.baseUrl}${path}?${new URLSearchParams(params).toString()}`;
    const response = await this.fetch(url, { headers: this.#headers(), signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Meta API ${path} failed: ${response.status} ${await response.text()}`);
    return response.json();
  }

  async post(path, body) {
    throw Object.assign(new Error("Meta Ads is a planning preview; provider writes require a reviewed execution adapter."), { code: "ads.writes_disabled" });
  }
}
