const accountName = (value) => /^accounts\/[A-Za-z0-9_-]+$/.test(value);
const locationName = (value) => /^accounts\/[A-Za-z0-9_-]+\/locations\/[A-Za-z0-9_-]+$/.test(value);
const reviewName = (value) => /^accounts\/[A-Za-z0-9_-]+\/locations\/[A-Za-z0-9_-]+\/reviews\/[A-Za-z0-9_-]+$/.test(value);

export class BusinessProfileClient {
  constructor({ accessToken, fetchImpl = fetch } = {}) { if (!accessToken) throw new Error("Google Business Profile is not connected"); this.accessToken = accessToken; this.fetch = fetchImpl; }
  async #request(url, options = {}) {
    const response = await this.fetch(url, { ...options, headers: { authorization: `Bearer ${this.accessToken}`, ...(options.body ? { "content-type": "application/json" } : {}) }, signal: AbortSignal.timeout(30_000) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(`Google Business Profile request failed (${response.status}): ${String(result.error?.message ?? "Check access and try again").slice(0, 200)}`), { status: 502 });
    return result;
  }
  async listAccounts() {
    const accounts = []; let token = "";
    do {
      const data = await this.#request(`https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
      accounts.push(...(data.accounts ?? [])); token = data.nextPageToken ?? "";
    } while (token && accounts.length < 200);
    return accounts.filter((account) => accountName(account.name));
  }
  async listLocations(account) {
    if (!accountName(account)) throw new Error("Choose a valid Google Business account");
    const locations = []; let token = "";
    do {
      const data = await this.#request(`https://mybusinessbusinessinformation.googleapis.com/v1/${account}/locations?readMask=name,title&pageSize=100${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
      locations.push(...(data.locations ?? []).map((location) => ({ ...location, postParent: `${account}/${location.name}` }))); token = data.nextPageToken ?? "";
    } while (token && locations.length < 1000);
    return locations.filter((location) => locationName(location.postParent));
  }
  async listPosts(parent) {
    if (!locationName(parent)) throw new Error("Choose a valid Google Business location");
    const posts = []; let token = "";
    do {
      const data = await this.#request(`https://mybusiness.googleapis.com/v4/${parent}/localPosts?pageSize=100${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
      posts.push(...(data.localPosts ?? [])); token = data.nextPageToken ?? "";
    } while (token && posts.length < 300);
    // shortcut: reconcile the latest 300 provider posts; add full pagination before high-volume accounts.
    return posts;
  }
  async createPost(parent, summary, website) {
    if (!locationName(parent)) throw new Error("Choose a valid Google Business location");
    if (typeof summary !== "string" || summary.length < 60 || summary.length > 1500) throw new Error("Post needs 60 to 1,500 characters of useful text");
    const post = { topicType: "STANDARD", summary };
    if (website) { const url = new URL(website); if (url.protocol !== "https:") throw new Error("Post website link must use HTTPS"); post.callToAction = { actionType: "LEARN_MORE", url: url.href }; }
    return this.#request(`https://mybusiness.googleapis.com/v4/${parent}/localPosts`, { method: "POST", body: JSON.stringify(post) });
  }
  async createApprovedPost(parent, { text, ctaUrl = "", mediaUrl = "", scheduledTime = "" } = {}) {
    if (!locationName(parent)) throw new Error("Choose a valid Google Business location");
    if (typeof text !== "string" || !text.trim() || text.trim().length > 1500) throw new Error("Google Business post needs 1 to 1,500 characters");
    const post = { topicType: "STANDARD", summary: text.trim() };
    if (ctaUrl) { const url = new URL(ctaUrl); if (url.protocol !== "https:") throw new Error("Post link must use HTTPS"); post.callToAction = { actionType: "LEARN_MORE", url: url.href }; }
    if (mediaUrl) { const url = new URL(mediaUrl); if (url.protocol !== "https:") throw new Error("Google Business media must use a public HTTPS URL"); post.media = [{ mediaFormat: "PHOTO", sourceUrl: url.href }]; }
    if (scheduledTime) { if (!Number.isFinite(Date.parse(scheduledTime))) throw new Error("Google Business schedule is invalid"); post.scheduledTime = new Date(scheduledTime).toISOString(); }
    return this.#request(`https://mybusiness.googleapis.com/v4/${parent}/localPosts`, { method: "POST", body: JSON.stringify(post) });
  }
  async listReviews(parent) {
    if (!locationName(parent)) throw new Error("Choose a valid Google Business location");
    const reviews = []; let token = "";
    do {
      const data = await this.#request(`https://mybusiness.googleapis.com/v4/${parent}/reviews?pageSize=50${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`);
      reviews.push(...(data.reviews ?? [])); token = data.nextPageToken ?? "";
    } while (token && reviews.length < 300);
    // shortcut: show the latest 300 reviews; add full pagination for high-volume locations.
    return reviews;
  }
  async replyToReview(name, comment) {
    if (!reviewName(name) || typeof comment !== "string" || !comment.trim() || Buffer.byteLength(comment, "utf8") > 4096) throw new Error("Choose a review and a reply under 4096 bytes");
    return this.#request(`https://mybusiness.googleapis.com/v4/${name}/reply`, { method: "PUT", body: JSON.stringify({ comment: comment.trim() }) });
  }
}
