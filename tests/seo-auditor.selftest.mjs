import assert from "node:assert/strict";
import { WebsiteAuditor } from "../core/runtime/index.mjs";

const pages = new Map([
  ["https://example.com/", `<!doctype html><html><head><title>Home</title></head><body><h1>Example</h1><a href="http://[">Broken link</a><a href="/services">Services</a><a href="/services">Duplicate</a><img src="x.jpg"></body></html>`],
  ["https://example.com/services", `<!doctype html><html><head><title>Printing Services in Jaipur | Example Company</title><meta name="description" content="Professional printing services for Jaipur companies, including brochures, catalogs and visiting cards with reliable local support."><link rel="canonical" href="https://example.com/services"></head><body><h1>Printing services in Jaipur</h1><p>${"Useful verified service information. ".repeat(30)}</p><script type="application/ld+json">{"@type":"LocalBusiness"}</script></body></html>`],
]);
const auditor = new WebsiteAuditor({ lookupImpl: async () => [{ address: "93.184.216.34" }], fetchImpl: async (url) => new Response(pages.get(url), { status: pages.has(url) ? 200 : 404, headers: { "content-type": "text/html" } }) });
const result = await auditor.auditSite("https://example.com", { maxPages: 5 });
assert.equal(result.pagesAudited, 2);
assert.equal(result.pages.filter((page) => page.url === "https://example.com/").length, 1, "a malformed link must not turn a fetched page into a second failure record");
assert.equal(result.externalEffects, false);
assert.ok(result.findings.some((finding) => finding.code === "missing-description"));
assert.ok(auditor.analyze("https://example.com/services", '<meta content="max-snippet:0, noindex" name="googlebot">').findings.some((item) => item.code === "noindex"));
assert.ok(auditor.analyze("https://example.com/services", "<h1>Service</h1>", { xRobotsTag: "googlebot: noindex" }).findings.some((item) => item.code === "noindex"));
assert.equal(auditor.analyze("https://example.com/services", "<h1>Service</h1>", { xRobotsTag: "otherbot: noindex" }).findings.some((item) => item.code === "noindex"), false);
const headersAuditor = new WebsiteAuditor({ lookupImpl: async () => [{ address: "93.184.216.34" }], fetchImpl: async () => new Response(pages.get("https://example.com/services"), { headers: { "content-type": "text/html", "x-robots-tag": "noindex" } }) });
assert.ok((await headersAuditor.auditSite("https://example.com/services")).findings.some((item) => item.code === "noindex"));
const looping = new WebsiteAuditor({ lookupImpl: async () => [{ address: "93.184.216.34" }], fetchImpl: async (url) => new Response(null, { status: 302, headers: { location: url } }) });
await assert.rejects(() => looping.fetchPage("https://example.com/"), /redirected too many times/);
const privateRedirect = new WebsiteAuditor({ lookupImpl: async () => [{ address: "93.184.216.34" }], fetchImpl: async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/" } }) });
await assert.rejects(() => privateRedirect.fetchPage("https://example.com/"), /Private/);
await assert.rejects(() => new WebsiteAuditor({ lookupImpl: async () => [{ address: "127.0.0.1" }] }).validateUrl("http://internal.example"), /Private/);
await assert.rejects(() => new WebsiteAuditor().validateUrl("https://100.100.100.100/"), /Private/, "the URL check must reject carrier-grade NAT before attempting a request");
await assert.rejects(() => new WebsiteAuditor().validateUrl("http://[::ffff:127.0.0.1]/"), /Private/, "IPv4-mapped loopback must be rejected before a request");
await assert.rejects(() => new WebsiteAuditor().fetchPage("https://100.100.100.100/"), /Private/, "the auditor must reject CGNAT targets before connecting");
const oversized = new WebsiteAuditor({ lookupImpl: async () => [{ address: "93.184.216.34" }], fetchImpl: async () => new Response("x".repeat(5_000_001), { headers: { "content-type": "text/html" } }) });
await assert.rejects(() => oversized.fetchPage("https://example.com/"), /too large/);
assert.equal(await oversized.fetchText("https://example.com/llms.txt"), null);
console.log("SEO auditor self-test passed");
