import assert from "node:assert/strict";
import test from "node:test";
import { BusinessProfileClient } from "../integrations/google/business-profile/client.mjs";
import {
  LinkedInSocialClient,
  MetaSocialClient,
} from "../integrations/social/provider-clients.mjs";

test("Google Business sends the exact approved standard post fields", async () => {
  let request;
  const client = new BusinessProfileClient({
    accessToken: "token",
    fetchImpl: async (url, options) => {
      request = { url, body: JSON.parse(options.body) };
      return {
        ok: true,
        json: async () => ({ name: "accounts/a/locations/l/localPosts/p" }),
      };
    },
  });
  const result = await client.createApprovedPost("accounts/a/locations/l", {
    text: "Exact approved update",
    ctaUrl: "https://example.com/service",
    mediaUrl: "https://cdn.example.com/image.jpg",
  });
  assert.ok(result.name);
  assert.equal(request.body.summary, "Exact approved update");
  assert.equal(
    request.body.media[0].sourceUrl,
    "https://cdn.example.com/image.jpg",
  );
});

test("Meta publishes Facebook text and Instagram public-image containers", async () => {
  const calls = [];
  const client = new MetaSocialClient({
    accessToken: "user",
    fetchImpl: async (url, options) => {
      calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
      if (url.endsWith("/media"))
        return { ok: true, json: async () => ({ id: "container" }) };
      if (url.endsWith("/media_publish"))
        return { ok: true, json: async () => ({ id: "ig-post" }) };
      return { ok: true, json: async () => ({ id: "fb-post" }) };
    },
  });
  assert.equal(
    await client.publishFacebook({
      pageId: "123",
      pageAccessToken: "page",
      text: "Exact text",
    }),
    "fb-post",
  );
  assert.equal(
    await client.publishInstagram({
      instagramId: "456",
      text: "Caption",
      mediaUrl: "https://cdn.example.com/a.jpg",
    }),
    "ig-post",
  );
  assert.equal(calls[1].body.image_url, "https://cdn.example.com/a.jpg");
});

test("LinkedIn uses versioned Posts API headers and organization author", async () => {
  let request;
  const client = new LinkedInSocialClient({
    accessToken: "token",
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return {
        ok: true,
        headers: new Headers({ "x-restli-id": "urn:li:share:1" }),
        json: async () => ({}),
      };
    },
  });
  assert.equal(
    await client.publishText({
      organizationId: "123",
      text: "Exact approved text",
    }),
    "urn:li:share:1",
  );
  assert.equal(request.options.headers["linkedin-version"], "202609");
  assert.equal(request.body.author, "urn:li:organization:123");
});
