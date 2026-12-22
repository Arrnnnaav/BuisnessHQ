import { createHmac, timingSafeEqual } from "node:crypto";

export class MetaWebhookHandler {
  constructor({ appSecret, audit, eventBus, tenantStore } = {}) {
    this.appSecret = appSecret;
    this.audit = audit;
    this.eventBus = eventBus;
    this.tenantStore = tenantStore;
  }

  verifySignature(payload, signatureHeader) {
    if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
    const expected = signatureHeader.slice(7);
    const hmac = createHmac("sha256", this.appSecret).update(payload).digest("hex");
    return timingSafeEqual(Buffer.from(hmac), Buffer.from(expected));
  }

  async handle(req) {
    // Verify signature
    const signature = req.headers["x-hub-signature-256"];
    const rawBody = req.rawBody ?? (await this.#getRawBody(req));

    if (!this.verifySignature(rawBody, signature)) {
      this.audit?.record({ action: "meta.webhook.signature-invalid", payload: rawBody.slice(0, 200) });
      return { success: false, error: "Invalid signature" };
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return { success: false, error: "Invalid JSON" };
    }

    if (body.object !== "ad_account" && body.object !== "page" && body.object !== "instagram") {
      return { success: true, ignored: true };
    }

    for (const entry of body.entry ?? []) {
      const changes = entry.changes ?? [];
      for (const change of changes) {
        await this.#processChange(change, entry.id);
      }
    }

    return { success: true };
  }

  async #processChange(change, entryId) {
    const { field, value } = change;

    if (field === "leadgen") {
      // Lead received
      await this.audit?.record({ action: "meta.lead.received", formId: value.form_id, leadgenId: value.leadgen_id, pageId: value.page_id });
      await this.eventBus?.emit({ type: "meta.lead.received", formId: value.form_id, leadgenId: value.leadgen_id, pageId: value.page_id, payload: value });

    } else if (field === "ads") {
      // Ad status change
      await this.audit?.record({ action: "meta.ad.status.changed", adId: value.ad_id, status: value.status, campaignId: value.campaign_id, adsetId: value.adset_id });
      await this.eventBus?.emit({ type: "meta.ad.status.changed", adId: value.ad_id, status: value.status, campaignId: value.campaign_id, adsetId: value.adset_id, payload: value });

    } else if (field === "adsets") {
      await this.audit?.record({ action: "meta.adset.status.changed", adsetId: value.adset_id, status: value.status, campaignId: value.campaign_id });
      await this.eventBus?.emit({ type: "meta.adset.status.changed", adsetId: value.adset_id, status: value.status, campaignId: value.campaign_id, payload: value });

    } else if (field === "campaigns") {
      await this.audit?.record({ action: "meta.campaign.status.changed", campaignId: value.campaign_id, status: value.status });
      await this.eventBus?.emit({ type: "meta.campaign.status.changed", campaignId: value.campaign_id, status: value.status, payload: value });

    } else if (field === "page" || field === "instagram") {
      // Page/IG post/comment/reaction
      await this.audit?.record({ action: `meta.${field}.activity`, entryId, field, value });
      await this.eventBus?.emit({ type: `meta.${field}.activity`, field, value, entryId });
    }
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

  // Subscribe to webhook topics
  async subscribe({ accessToken, appId, callbackUrl, verifyToken, fields = ["leadgen", "ads", "adsets", "campaigns", "page", "instagram"] } = {}) {
    const url = `https://graph.facebook.com/v21.0/${appId}/subscriptions`;
    const params = new URLSearchParams({
      access_token: accessToken,
      object: "application",
      callback_url: callbackUrl,
      fields: fields.join(","),
      verify_token: verifyToken,
      include_values: "true"
    });

    const response = await fetch(url, { method: "POST", body: params });
    return response.json();
  }
}
