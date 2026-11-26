import { createHmac, timingSafeEqual } from "node:crypto";

export class OpenAIAdsWebhookHandler {
  constructor({ webhookSecret, audit, eventBus, tenantStore } = {}) {
    this.webhookSecret = webhookSecret;
    this.audit = audit;
    this.eventBus = eventBus;
    this.tenantStore = tenantStore;
  }

  verifySignature(payload, signatureHeader) {
    if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
    const expected = signatureHeader.slice(7);
    const hmac = createHmac("sha256", this.webhookSecret).update(payload).digest("hex");
    return timingSafeEqual(Buffer.from(hmac), Buffer.from(expected));
  }

  async handle(req) {
    const signature = req.headers["x-openai-ads-signature"] || req.headers["x-webhook-signature"];
    const rawBody = req.rawBody ?? (await this.#getRawBody(req));

    if (!this.verifySignature(rawBody, signature)) {
      this.audit?.record({ action: "openai_ads.webhook.signature-invalid", payload: rawBody.slice(0, 200) });
      return { success: false, error: "Invalid signature" };
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return { success: false, error: "Invalid JSON" };
    }

    // Handle different event types
    const eventType = body.event_type || body.type;

    switch (eventType) {
      case "campaign.created":
      case "campaign.updated":
      case "campaign.deleted":
      case "campaign.status_changed":
        await this.#handleCampaignEvent(body);
        break;
      case "ad_group.created":
      case "ad_group.updated":
      case "ad_group.deleted":
        await this.#handleAdGroupEvent(body);
        break;
      case "ad.created":
      case "ad.updated":
      case "ad.deleted":
      case "ad.status_changed":
        await this.#handleAdEvent(body);
        break;
      case "creative.uploaded":
      case "creative.processed":
        await this.#handleCreativeEvent(body);
        break;
      case "audience.created":
      case "audience.updated":
        await this.#handleAudienceEvent(body);
        break;
      case "billing.threshold_reached":
      case "billing.payment_failed":
        await this.#handleBillingEvent(body);
        break;
      case "insights.daily_ready":
        await this.#handleInsightsReady(body);
        break;
      default:
        console.log(`Unhandled OpenAI Ads webhook event: ${eventType}`);
    }

    this.audit?.record({ action: "openai_ads.webhook.received", eventType, payload: body });
    return { success: true };
  }

  async #handleCampaignEvent(body) {
    const { advertiser_id, campaign_id, status, name } = body.data || body;
    await this.audit?.record({ action: "openai_ads.campaign.event", advertiserId: advertiser_id, campaignId: campaign_id, status, name });
    await this.eventBus?.emit({ type: "openai_ads.campaign.event", advertiserId: advertiser_id, campaignId: campaign_id, status, name, payload: body });
  }

  async #handleAdGroupEvent(body) {
    const { advertiser_id, campaign_id, ad_group_id, status } = body.data || body;
    await this.audit?.record({ action: "openai_ads.ad_group.event", advertiserId: advertiser_id, campaignId: campaign_id, adGroupId: ad_group_id, status });
    await this.eventBus?.emit({ type: "openai_ads.ad_group.event", advertiserId: advertiser_id, campaignId: campaign_id, adGroupId: ad_group_id, status, payload: body });
  }

  async #handleAdEvent(body) {
    const { advertiser_id, campaign_id, ad_group_id, ad_id, status } = body.data || body;
    await this.audit?.record({ action: "openai_ads.ad.event", advertiserId: advertiser_id, campaignId: campaign_id, adGroupId: ad_group_id, adId: ad_id, status });
    await this.eventBus?.emit({ type: "openai_ads.ad.event", advertiserId: advertiser_id, campaignId: campaign_id, adGroupId: ad_group_id, adId: ad_id, status, payload: body });
  }

  async #handleCreativeEvent(body) {
    const { advertiser_id, creative_id, status } = body.data || body;
    await this.audit?.record({ action: "openai_ads.creative.event", advertiserId: advertiser_id, creativeId: creative_id, status });
    await this.eventBus?.emit({ type: "openai_ads.creative.event", advertiserId: advertiser_id, creativeId: creative_id, status, payload: body });
  }

  async #handleAudienceEvent(body) {
    const { advertiser_id, audience_id, status } = body.data || body;
    await this.audit?.record({ action: "openai_ads.audience.event", advertiserId: advertiser_id, audienceId: audience_id, status });
    await this.eventBus?.emit({ type: "openai_ads.audience.event", advertiserId: advertiser_id, audienceId: audience_id, status, payload: body });
  }

  async #handleBillingEvent(body) {
    const { advertiser_id, amount, currency, status } = body.data || body;
    await this.audit?.record({ action: "openai_ads.billing.event", advertiserId: advertiser_id, amount, currency, status });
    await this.eventBus?.emit({ type: "openai_ads.billing.event", advertiserId: advertiser_id, amount, currency, status, payload: body });
  }

  async #handleInsightsReady(body) {
    const { advertiser_id, date_range } = body.data || body;
    await this.audit?.record({ action: "openai_ads.insights.ready", advertiserId: advertiser_id, dateRange: date_range });
    await this.eventBus?.emit({ type: "openai_ads.insights.ready", advertiserId: advertiser_id, dateRange: date_range, payload: body });
  }

  async #getRawBody(req) {
    if (req.rawBody) return req.rawBody;
    return new Promise((resolve, reject) => {
      let data = "";
      req.on("data", chunk => { data += chunk; });
      req.on("end", () => resolve(data));
      req.on("error", reject);
    });
  }

  // Register webhook endpoint
  async registerWebhook({ accessToken, advertiserId, callbackUrl, events = ["campaign.*", "ad_group.*", "ad.*", "creative.*", "audience.*", "billing.*", "insights.*"] } = {}) {
    const response = await fetch(`${this.baseUrl}/advertisers/${advertiserId}/webhooks`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url: callbackUrl, events, secret: this.webhookSecret })
    });
    return response.json();
  }
}
