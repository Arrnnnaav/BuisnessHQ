const providerError = (provider, response, payload) =>
  Object.assign(
    new Error(
      `${provider} rejected the post (${response.status}): ${String(payload?.error?.message ?? "Check permissions and content").slice(0, 200)}`,
    ),
    { code: "social.provider_rejected", provider, status: response.status },
  );
const publicImage = (value) => {
  const url = new URL(value);
  if (url.protocol !== "https:")
    throw new Error("Social image must use a public HTTPS URL");
  return url.href;
};

export class MetaSocialClient {
  constructor({ accessToken, fetchImpl = fetch, apiVersion = "v27.0" } = {}) {
    if (!accessToken)
      throw new Error("Meta social publishing is not connected");
    this.accessToken = accessToken;
    this.fetch = fetchImpl;
    this.base = `https://graph.facebook.com/${apiVersion}`;
  }
  async #request(
    path,
    { method = "GET", token = this.accessToken, body } = {},
  ) {
    const response = await this.fetch(`${this.base}/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw providerError("Meta", response, payload);
    return payload;
  }
  async pages() {
    const result = await this.#request(
      "me/accounts?fields=id,name,access_token,instagram_business_account&limit=100",
    );
    return (result.data ?? [])
      .filter((page) => page.id && page.access_token)
      .map((page) => ({
        id: page.id,
        name: page.name ?? page.id,
        pageAccessToken: page.access_token,
        instagramId: page.instagram_business_account?.id ?? null,
      }));
  }
  async publishFacebook({ pageId, pageAccessToken, text, mediaUrl = "" }) {
    if (
      !/^\d+$/.test(pageId ?? "") ||
      !pageAccessToken ||
      typeof text !== "string" ||
      !text.trim()
    )
      throw new Error("Facebook Page post is incomplete");
    const path = mediaUrl ? `${pageId}/photos` : `${pageId}/feed`;
    const body = mediaUrl
      ? { url: publicImage(mediaUrl), caption: text.trim(), published: true }
      : { message: text.trim(), published: true };
    const result = await this.#request(path, {
      method: "POST",
      token: pageAccessToken,
      body,
    });
    const id = result.post_id ?? result.id;
    if (!id) throw new Error("Meta did not return a Facebook post ID");
    return id;
  }
  async publishInstagram({ instagramId, text, mediaUrl }) {
    if (
      !/^\d+$/.test(instagramId ?? "") ||
      typeof text !== "string" ||
      !text.trim()
    )
      throw new Error("Instagram post is incomplete");
    const container = await this.#request(`${instagramId}/media`, {
      method: "POST",
      body: { image_url: publicImage(mediaUrl), caption: text.trim() },
    });
    if (!container.id)
      throw new Error("Meta did not return an Instagram container ID");
    const result = await this.#request(`${instagramId}/media_publish`, {
      method: "POST",
      body: { creation_id: container.id },
    });
    if (!result.id)
      throw new Error("Meta did not return an Instagram media ID");
    return result.id;
  }
}

export class LinkedInSocialClient {
  constructor({ accessToken, fetchImpl = fetch, version = "202609" } = {}) {
    if (!accessToken) throw new Error("LinkedIn publishing is not connected");
    this.accessToken = accessToken;
    this.fetch = fetchImpl;
    this.version = version;
  }
  async publishText({ organizationId, text }) {
    if (
      !/^\d+$/.test(organizationId ?? "") ||
      typeof text !== "string" ||
      !text.trim() ||
      text.trim().length > 3000
    )
      throw new Error("LinkedIn organization post is invalid");
    const response = await this.fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.accessToken}`,
        "content-type": "application/json",
        "linkedin-version": this.version,
        "x-restli-protocol-version": "2.0.0",
      },
      body: JSON.stringify({
        author: `urn:li:organization:${organizationId}`,
        commentary: text.trim(),
        visibility: "PUBLIC",
        distribution: {
          feedDistribution: "MAIN_FEED",
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw providerError("LinkedIn", response, payload);
    const id = response.headers.get("x-restli-id") ?? payload.id;
    if (!id) throw new Error("LinkedIn did not return a post ID");
    return id;
  }
}
