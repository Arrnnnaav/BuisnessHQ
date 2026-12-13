import { createHash, randomBytes } from "node:crypto";

const SCOPE = "https://www.googleapis.com/auth/business.manage";
const encoded = (value) => value.toString("base64url");

export class BusinessProfileOAuth {
  constructor({ clientId, clientSecret, redirectUri, fetchImpl = fetch } = {}) {
    this.clientId = clientId; this.clientSecret = clientSecret; this.redirectUri = redirectUri; this.fetch = fetchImpl; this.pending = new Map();
  }
  get configured() { return Boolean(this.clientId && this.clientSecret && this.redirectUri); }
  begin(ownerId) {
    if (!this.configured) throw Object.assign(new Error("Google Business Profile connection is awaiting platform setup"), { status: 503 });
    const state = encoded(randomBytes(24)); const verifier = encoded(randomBytes(48));
    this.pending.set(state, { ownerId, verifier, createdAt: Date.now() });
    const params = new URLSearchParams({ client_id: this.clientId, redirect_uri: this.redirectUri, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state, code_challenge: encoded(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256" });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  }
  async #token(body) {
    const response = await this.fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), signal: AbortSignal.timeout(30_000) });
    const result = await response.json();
    if (!response.ok || !result.access_token) throw Object.assign(new Error(`Google connection failed: ${result.error_description ?? result.error ?? response.status}`), { status: 502 });
    return result;
  }
  async exchange({ state, code }) {
    const pending = this.pending.get(state); this.pending.delete(state);
    if (!pending || Date.now() - pending.createdAt > 10 * 60_000 || !code) throw new Error("Google connection expired; start again");
    const result = await this.#token({ code, client_id: this.clientId, client_secret: this.clientSecret, redirect_uri: this.redirectUri, code_verifier: pending.verifier, grant_type: "authorization_code" });
    if (!result.refresh_token || !String(result.scope ?? "").split(" ").includes(SCOPE)) throw new Error("Google did not grant ongoing Business Profile access");
    return { ownerId: pending.ownerId, config: { accessToken: result.access_token, refreshToken: result.refresh_token, expiresAt: Date.now() + Number(result.expires_in ?? 3600) * 1000 } };
  }
  async refresh(config) {
    if (!this.configured || !config?.refreshToken) throw new Error("Google Business Profile needs to be connected again");
    const result = await this.#token({ client_id: this.clientId, client_secret: this.clientSecret, refresh_token: config.refreshToken, grant_type: "refresh_token" });
    return { ...config, accessToken: result.access_token, expiresAt: Date.now() + Number(result.expires_in ?? 3600) * 1000 };
  }
}
