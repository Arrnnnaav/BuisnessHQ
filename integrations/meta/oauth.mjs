import { randomUUID } from "node:crypto";

export class MetaOAuth {
  constructor({ stateStore = new Map(), fetchImpl = fetch } = {}) {
    this.stateStore = stateStore;
    this.fetch = fetchImpl;
    this.authBase = "https://www.facebook.com/v27.0/dialog/oauth";
    this.tokenUrl = "https://graph.facebook.com/v27.0/oauth/access_token";
    this.longLivedUrl = "https://graph.facebook.com/v27.0/oauth/access_token";
    this.debugUrl = "https://graph.facebook.com/debug_token";
  }

  begin({ ownerId, clientId, clientSecret, redirectUri, scope = "ads_read,pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,leads_retrieval" }) {
    const state = randomUUID();
    const verifier = randomUUID();
    const codeChallenge = verifier; // PKCE S256 would need crypto.subtle, keep simple for now

    this.stateStore.set(state, { ownerId, clientId, clientSecret, redirectUri, verifier, scope, createdAt: Date.now() });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope,
      response_type: "code",
      code_challenge: codeChallenge,
      code_challenge_method: "plain"
    });

    return `${this.authBase}?${params.toString()}`;
  }

  async exchange({ state, code }) {
    const request = this.stateStore.get(state);
    this.stateStore.delete(state);
    if (!request) throw new Error("OAuth request expired or is invalid");
    if (Date.now() - request.createdAt > 10 * 60 * 1000) throw new Error("OAuth request expired");

    const params = new URLSearchParams({
      client_id: request.clientId,
      client_secret: request.clientSecret,
      redirect_uri: request.redirectUri,
      code,
      grant_type: "authorization_code"
    });

    const response = await this.fetch(this.tokenUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: params, signal: AbortSignal.timeout(30000) });
    const tokens = await response.json();
    if (!response.ok) throw new Error(`Meta OAuth failed: ${tokens.error_description ?? tokens.error}`);

    // Exchange for long-lived token (60 days)
    const longParams = new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: request.clientId,
      client_secret: request.clientSecret,
      fb_exchange_token: tokens.access_token
    });

    const longResponse = await this.fetch(this.longLivedUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: longParams, signal: AbortSignal.timeout(30000) });
    const longTokens = await longResponse.json();
    if (!longResponse.ok) throw new Error(`Meta token exchange failed: ${longTokens.error_description ?? longTokens.error}`);

    // Get ad accounts the user can access
    const accountsResponse = await this.fetch("https://graph.facebook.com/v27.0/me/adaccounts", { headers: { authorization: `Bearer ${longTokens.access_token}` }, signal: AbortSignal.timeout(30000) });
    const accountsData = await accountsResponse.json();

    // Get pages
    const pagesResponse = await this.fetch("https://graph.facebook.com/v27.0/me/accounts", { headers: { authorization: `Bearer ${longTokens.access_token}` }, signal: AbortSignal.timeout(30000) });
    const pagesData = await pagesResponse.json();

    return {
      ownerId: request.ownerId,
      config: {
        clientId: request.clientId,
        clientSecret: request.clientSecret,
        accessToken: longTokens.access_token,
        expiresAt: Date.now() + (Number(longTokens.expires_in ?? 5184000) * 1000),
        scope: request.scope,
        adAccountIds: (accountsData.data ?? []).map(a => a.id),
        pageIds: (pagesData.data ?? []).map(p => p.id)
      }
    };
  }

  async refresh(config) {
    if (!config.accessToken) throw new Error("Meta access token is missing");
    const params = new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      fb_exchange_token: config.accessToken
    });

    const response = await this.fetch(this.longLivedUrl, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: params, signal: AbortSignal.timeout(30000) });
    const tokens = await response.json();
    if (!response.ok) throw new Error(`Meta token refresh failed: ${tokens.error_description ?? tokens.error}`);

    return { ...config, accessToken: tokens.access_token, expiresAt: Date.now() + (Number(tokens.expires_in ?? 5184000) * 1000) };
  }

  async validateToken(accessToken) {
    const response = await this.fetch(`${this.debugUrl}?input_token=${accessToken}&access_token=${accessToken}`, { signal: AbortSignal.timeout(10000) });
    return response.json();
  }
}
