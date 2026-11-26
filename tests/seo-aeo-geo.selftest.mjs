import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WebsiteAuditor } from "../core/seo/website-auditor.mjs";
import { AEO_GEO_RULES, analyzeAeoGeo, analyzeSiteSignals, robotsBlocksAgent } from "../core/seo/aeo-geo.mjs";
import { SeoOpportunityEngine } from "../plugins/seo/opportunity-engine.mjs";
import { SiteChangeValidator, SeoPrePublishValidator, validateSitePayload } from "../plugins/seo/validators.mjs";

// Each AEO/GEO finding code is exercised against fixture HTML that should trigger it, plus a
// fixture that should not. The classic findings and score must be unchanged by the new checks.

const codes = (findings) => findings.map((item) => item.code).sort();
const has = (findings, code) => findings.some((item) => item.code === code);
const ld = (value) => `<script type="application/ld+json">${typeof value === "string" ? value : JSON.stringify(value)}</script>`;
const page = (head, body) => `<!doctype html><html><head><title>Fixture</title>${head}</head><body>${body}</body></html>`;
const words = (count) => Array.from({ length: count }, (_, index) => `word${index}`).join(" ");
const ORG = { "@context": "https://schema.org", "@type": "Organization", name: "Acme", url: "https://example.com", sameAs: ["https://www.linkedin.com/company/acme"] };

// ---- rule export ---------------------------------------------------------------------------
const exported = JSON.parse(readFileSync(new URL("../core/seo/rules/aeo-geo.json", import.meta.url), "utf8"));
const expectedCodes = ["missing-llms-txt", "invalid-jsonld", "missing-org-schema", "missing-faq-schema", "missing-article-schema", "no-answer-first-block", "ai-crawlers-blocked", "missing-sameas-entities", "missing-sitemap", "missing-author-eeat"];
assert.deepEqual(exported.rules.map((rule) => rule.code).sort(), [...expectedCodes].sort());
for (const rule of exported.rules) {
  assert.ok(["high", "medium", "low", "info"].includes(rule.severity), rule.code);
  assert.ok(["aeo", "geo", "seo"].includes(rule.category), rule.code);
  assert.ok(rule.message && rule.fixType, rule.code);
}
assert.equal(AEO_GEO_RULES.length, exported.rules.length);
assert.deepEqual(exported.aiCrawlers, ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "OAI-SearchBot"]);

// ---- a clean home page has no page-level findings -------------------------------------------
assert.deepEqual(analyzeAeoGeo("https://example.com/", page(ld(ORG), "<h1>Acme</h1>")), []);

// ---- invalid-jsonld ------------------------------------------------------------------------
assert.ok(has(analyzeAeoGeo("https://example.com/about", page(ld("{not json"), "")), "invalid-jsonld"), "unparseable JSON-LD");
assert.ok(has(analyzeAeoGeo("https://example.com/about", page(ld({ "@type": "WebPage" }), "")), "invalid-jsonld"), "missing @context");
assert.ok(has(analyzeAeoGeo("https://example.com/about", page(ld({ "@context": "https://schema.org", name: "x" }), "")), "invalid-jsonld"), "missing @type");
assert.equal(has(analyzeAeoGeo("https://example.com/about", page(ld({ "@context": "https://schema.org", "@graph": [ORG, { "@type": "WebSite", name: "Acme" }] }), "")), "invalid-jsonld"), false, "@graph is valid");

// ---- missing-org-schema (home page only) ---------------------------------------------------
assert.ok(has(analyzeAeoGeo("https://example.com/", page(ld({ "@context": "https://schema.org", "@type": "WebSite", name: "Acme" }), "")), "missing-org-schema"));
assert.equal(has(analyzeAeoGeo("https://example.com/contact", page("", "")), "missing-org-schema"), false, "only the home page needs an Organization");
assert.equal(has(analyzeAeoGeo("https://example.com/", page(ld({ ...ORG, "@type": "LocalBusiness" }), "")), "missing-org-schema"), false);

// ---- missing-sameas-entities ---------------------------------------------------------------
assert.ok(has(analyzeAeoGeo("https://example.com/", page(ld({ ...ORG, sameAs: [] }), "")), "missing-sameas-entities"));
assert.ok(has(analyzeAeoGeo("https://example.com/", page(ld({ ...ORG, "@type": "Person", sameAs: undefined }), "")), "missing-sameas-entities"));

// ---- missing-faq-schema and no-answer-first-block -------------------------------------------
const answered = `<h2>What does Acme print?</h2><p>${words(50)}</p><h2>How fast is delivery?</h2><p>${words(45)}</p>`;
const faqLd = ld({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [] });
let findings = analyzeAeoGeo("https://example.com/services", page("", answered));
assert.deepEqual(codes(findings), ["missing-faq-schema"], "questions without FAQPage schema; answers are fine");
assert.deepEqual(analyzeAeoGeo("https://example.com/services", page(faqLd, answered)), []);
findings = analyzeAeoGeo("https://example.com/services", page(faqLd, `<h2>What does Acme print?</h2><p>Lots.</p><h3>Why us?</h3><p>${words(90)}</p><h2>Our story</h2><p>short</p>`));
assert.deepEqual(findings, [], "no arbitrary answer word-count threshold");
assert.ok(has(analyzeAeoGeo("https://example.com/services", page(faqLd, "<h2>Is there an answer?</h2><ul><li>no paragraph</li></ul>")), "no-answer-first-block"));

// ---- missing-article-schema and missing-author-eeat -----------------------------------------
findings = analyzeAeoGeo("https://example.com/blog/how-to-print", page("", "<h1>How to print</h1>"));
assert.deepEqual(codes(findings), ["missing-article-schema", "missing-author-eeat"]);
const article = { "@context": "https://schema.org", "@type": "BlogPosting", headline: "How to print" };
assert.deepEqual(codes(analyzeAeoGeo("https://example.com/blog/how-to-print", page(ld(article), ""))), ["missing-author-eeat"]);
assert.deepEqual(analyzeAeoGeo("https://example.com/blog/how-to-print", page(ld({ ...article, author: { "@type": "Person", name: "Asha" } }), "")), []);
assert.deepEqual(analyzeAeoGeo("https://example.com/blog/how-to-print", page(`${ld(article)}<meta name="author" content="Asha">`, "")), [], "a meta author also counts");
assert.ok(has(analyzeAeoGeo("https://example.com/p", page('<meta property="og:type" content="article">', "")), "missing-article-schema"), "og:type article marks a post");
assert.equal(has(analyzeAeoGeo("https://example.com/blog", page("", "")), "missing-article-schema"), false, "the blog index is not a post");

// ---- site-level: optional llms.txt, owner crawler policy and missing sitemap -----------------
const NOW = Date.parse("2026-09-25T00:00:00Z");
const freshSitemap = "<urlset><url><loc>https://example.com/</loc><lastmod>2026-09-01</lastmod></url></urlset>";
assert.deepEqual(analyzeSiteSignals({ llmsTxt: "# Acme\n", robotsTxt: "User-agent: *\nAllow: /\n", sitemapXml: freshSitemap, now: NOW }), []);
assert.deepEqual(codes(analyzeSiteSignals({ llmsTxt: null, robotsTxt: "", sitemapXml: freshSitemap, now: NOW })), ["missing-llms-txt"]);
assert.deepEqual(codes(analyzeSiteSignals({ llmsTxt: "   ", robotsTxt: "", sitemapXml: freshSitemap, now: NOW })), ["missing-llms-txt"], "an empty llms.txt counts as missing");
assert.deepEqual(codes(analyzeSiteSignals({ llmsTxt: "# A", sitemapXml: "<urlset><url><lastmod>2025-01-01</lastmod></url></urlset>", now: NOW })), [], "an old truthful lastmod is not a defect");
assert.deepEqual(codes(analyzeSiteSignals({ llmsTxt: "# A", sitemapXml: "<urlset><url><loc>x</loc></url></urlset>", now: NOW })), [], "lastmod is optional");
assert.deepEqual(codes(analyzeSiteSignals({ llmsTxt: "# A", sitemapXml: null, now: NOW })), ["missing-sitemap"], "no sitemap at the checked location");

const robots = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
assert.equal(robotsBlocksAgent(robots, "GPTBot"), true);
assert.equal(robotsBlocksAgent(robots, "ClaudeBot"), false, "falls back to the * group");
assert.equal(robotsBlocksAgent("User-agent: *\nDisallow: /\n", "PerplexityBot"), true);
assert.equal(robotsBlocksAgent("User-agent: *\nDisallow: /admin\n", "PerplexityBot"), false, "a partial disallow is not a block");
findings = analyzeSiteSignals({ llmsTxt: "# A", robotsTxt: robots, sitemapXml: freshSitemap, crawlerPolicy: { default: true, bots: {} }, now: NOW });
assert.deepEqual(codes(findings), ["ai-crawlers-blocked"]); assert.deepEqual(findings[0].crawlers, ["GPTBot"], "CCBot is not on the AI policy list");
assert.deepEqual(analyzeSiteSignals({ llmsTxt: "# A", robotsTxt: robots, sitemapXml: freshSitemap }), [], "an unknown owner policy cannot be treated as permission");
// The owner's policy decides: blocking a bot the owner also blocks is not a finding.
assert.deepEqual(analyzeSiteSignals({ llmsTxt: "# A", robotsTxt: robots, sitemapXml: freshSitemap, crawlerPolicy: { default: true, bots: { GPTBot: false } }, now: NOW }), []);
assert.deepEqual(analyzeSiteSignals({ llmsTxt: "# A", robotsTxt: "User-agent: *\nDisallow: /\n", sitemapXml: freshSitemap, crawlerPolicy: { default: false, bots: {} }, now: NOW }), []);
findings = analyzeSiteSignals({ llmsTxt: "# A", robotsTxt: "User-agent: *\nDisallow: /\n", sitemapXml: freshSitemap, crawlerPolicy: { default: true, bots: {} }, now: NOW });
assert.deepEqual(findings[0].crawlers, ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "OAI-SearchBot"]);

// ---- analyze() keeps the classic findings and score; auditSiteAeoGeo adds site checks --------
const site = new Map([
  ["https://example.com/", { type: "text/html", body: page(ld({ ...ORG, sameAs: [] }), `<h1>Acme</h1><a href="/blog/post-1">Post</a>`) }],
  ["https://example.com/blog/post-1", { type: "text/html", body: page("", "<h1>Post</h1><h2>Why print?</h2><p>Because.</p>") }],
  ["https://example.com/robots.txt", { type: "text/plain", body: "User-agent: ClaudeBot\nDisallow: /\n" }],
  ["https://example.com/sitemap.xml", { type: "application/xml", body: "<urlset><url><lastmod>2024-01-01</lastmod></url></urlset>" }],
  // A SPA catch-all serving HTML for /llms.txt must not count as an llms.txt.
  ["https://example.com/llms.txt", { type: "text/html", body: "<html>app shell</html>" }],
]);
const auditor = new WebsiteAuditor({ lookupImpl: async () => [{ address: "93.184.216.34" }], fetchImpl: async (url) => { const hit = site.get(url); return new Response(hit?.body ?? "not found", { status: hit ? 200 : 404, headers: { "content-type": hit?.type ?? "text/plain" } }); } });
const home = auditor.analyze("https://example.com/", site.get("https://example.com/").body);
assert.deepEqual(codes(home.findings), ["missing-canonical", "missing-description", "thin-content", "title-length"], "generic sites do not need LocalBusiness markup");
assert.equal(home.score, 100 - (5 + 10), "informational length and word-count hints do not reduce the score");
assert.deepEqual(codes(home.aeoGeoFindings), ["missing-sameas-entities"]);
const plain = await auditor.auditSite("https://example.com/", { maxPages: 5 });
assert.equal(plain.aeoGeoFindings, undefined, "auditSite() output is unchanged");
const full = await auditor.auditSiteAeoGeo("https://example.com/", { maxPages: 5, now: NOW });
assert.equal(full.pagesAudited, 2); assert.equal(full.site.llmsTxtPresent, false);
assert.deepEqual([...new Set(codes(full.aeoGeoFindings))], ["missing-article-schema", "missing-author-eeat", "missing-faq-schema", "missing-llms-txt", "missing-sameas-entities"]);
assert.ok(full.aeoGeoScore >= 0 && full.aeoGeoScore < 100);
assert.equal(full.aeoGeoFindings.find((item) => item.code === "missing-llms-txt").url, "https://example.com");

// ---- opportunities --------------------------------------------------------------------------
const engine = new SeoOpportunityEngine();
const opportunities = engine.discoverFromAudit({ tenantId: "t1", audit: full, companyBrainRefs: [{ id: "fact-1" }] });
assert.ok(opportunities.every((item) => ["aeo_gap", "geo_gap"].includes(item.type)));
assert.ok(opportunities.some((item) => item.type === "aeo_gap" && item.findingCode === "missing-faq-schema" && item.businessValue === 0.2));
assert.ok(opportunities.some((item) => item.type === "geo_gap" && item.findingCode === "missing-llms-txt" && item.fixType === "llms_txt" && item.businessValue === 0.2));
assert.equal(opportunities.some((item) => item.findingCode === "missing-sitemap"), false, "category seo is not an AEO/GEO gap");
assert.equal(opportunities.every((item) => Object.isFrozen(item.evidence) && item.evidenceHash.length === 64), true);
assert.equal(new Set(opportunities.map((item) => `${item.findingCode}|${item.page}`)).size, opportunities.length, "deduplicated");
assert.equal(engine.discover({ tenantId: "t1", rows: [{ query: "print", page: "https://example.com/", clicks: 1, impressions: 500, ctr: 0.002, position: 5 }] })[0].type, "low_ctr", "discover() unchanged");
assert.deepEqual(engine.discover({ tenantId: "t1", rows: [{ query: "print", page: "https://example.com/", clicks: 20, impressions: 100, ctr: 0.2, position: 1 }] }), [], "a healthy query is not an opportunity");
assert.equal(engine.classify({ query: "print", page: "https://example.com/a", impressions: 20, ctr: 0.1, position: 8, previousPosition: null }), null, "two URLs alone do not prove cannibalization or wrong intent");
assert.equal(engine.discover({ tenantId: "t1", rows: [{ query: "print", page: "https://example.com/", clicks: 1, impressions: 500, ctr: 0.002, position: 5 }], companyBrainRefs: [{ id: "empty", value: "" }] })[0].businessValue, 0.7, "an empty fact cannot raise business value");

// ---- payload validation ----------------------------------------------------------------------
const pass = (checks) => checks.every((check) => check.passed);
const failed = (checks) => checks.filter((check) => !check.passed).map((check) => check.code);
const routesBefore = JSON.stringify({ "/": { title: "Acme", description: "Short.", canonical: "/", robots: "index,follow" }, "/styleguide": { title: "Styleguide", description: "x", canonical: "/styleguide", robots: "noindex" } });
const goodRoutes = { ...JSON.parse(routesBefore), "/": { title: "Acme Printing — brochures and business cards", description: "Acme prints brochures, flyers and business cards for small businesses, with proofs before every print run.", canonical: "/", robots: "index,follow" } };
assert.ok(pass(validateSitePayload({ type: "meta", content: goodRoutes, current: routesBefore })), "only changed routes are length-checked");
assert.ok(failed(validateSitePayload({ type: "meta", content: { ...goodRoutes, "/": { ...goodRoutes["/"], robots: "noindex" } }, current: routesBefore })).includes("indexing-preserved:/"));
assert.ok(failed(validateSitePayload({ type: "meta", content: { ...goodRoutes, "/": { ...goodRoutes["/"], canonical: "/other" } }, current: routesBefore })).includes("canonical-preserved:/"));
assert.ok(failed(validateSitePayload({ type: "meta", content: { "/": goodRoutes["/"] }, current: routesBefore })).includes("meta-no-route-removed"));
assert.ok(failed(validateSitePayload({ type: "meta", content: { ...goodRoutes, "/": { ...goodRoutes["/"], h1: "x" } }, current: routesBefore })).includes("meta-fields"));
assert.ok(failed(validateSitePayload({ type: "meta", content: "{oops", current: routesBefore })).includes("meta-json"));

assert.ok(pass(validateSitePayload({ type: "jsonld", content: JSON.stringify(ORG) })));
assert.ok(failed(validateSitePayload({ type: "jsonld", content: { ...ORG, "@context": "https://example.org" } })).includes("jsonld-context"));
assert.ok(failed(validateSitePayload({ type: "jsonld", content: { ...ORG, "@type": "MadeUpThing" } })).includes("jsonld-type"));
assert.ok(failed(validateSitePayload({ type: "jsonld", content: [ORG] })).includes("jsonld-object"));

const goodFaq = { route: "/", items: [{ q: "What does Acme print?", a: "Acme prints brochures, flyers, business cards and posters for small businesses, with a proof sent before each run." }] };
assert.ok(pass(validateSitePayload({ type: "faq", content: goodFaq })));
assert.ok(failed(validateSitePayload({ type: "faq", content: { items: [{ q: "Tell me", a: goodFaq.items[0].a }] } })).includes("faq-questions"));
assert.ok(failed(validateSitePayload({ type: "faq", content: { items: [goodFaq.items[0], goodFaq.items[0]] } })).includes("faq-unique"));
assert.ok(failed(validateSitePayload({ type: "faq", content: { items: [] } })).includes("faq-items"));

assert.ok(pass(validateSitePayload({ type: "llms_txt", content: "# Acme\n\n> Printing.\n" })));
assert.ok(failed(validateSitePayload({ type: "llms_txt", content: "Acme\n" })).includes("llms-h1"));
assert.ok(failed(validateSitePayload({ type: "llms_txt", content: `# Acme\n${"x".repeat(51 * 1024)}` })).includes("llms-size"));

assert.ok(pass(validateSitePayload({ type: "crawler_policy", content: { default: true, bots: { GPTBot: true, CCBot: false }, disallowPaths: ["/styleguide"] } })));
assert.ok(failed(validateSitePayload({ type: "crawler_policy", content: { bots: { GPTBot: "maybe" } } })).includes("crawler-values"));
assert.ok(failed(validateSitePayload({ type: "crawler_policy", content: { bots: {}, disallowPaths: ["/"] } })).includes("crawler-paths"), "a crawler policy can never block the whole site");
assert.ok(failed(validateSitePayload({ type: "css", content: "" })).includes("payload-type"));

// Grounding rules apply to what a change introduces.
const siteValidator = new SiteChangeValidator();
assert.equal(siteValidator.validate({ changes: [{ path: "content/faq/home.json", type: "faq", content: goodFaq }] }).passed, true);
const invented = siteValidator.validate({ changes: [{ path: "content/faq/home.json", type: "faq", content: { items: [{ q: "How much are brochures?", a: "Guaranteed lowest prices in Jaipur, from just ₹99 per hundred brochures, delivered anywhere in the city the same day." }] } }] });
assert.equal(invented.passed, false);
assert.deepEqual(invented.checks.filter((check) => !check.passed).map((check) => check.code.split("#")[1]).sort(), ["location-grounded", "no-guarantee", "no-invented-price"]);
assert.equal(siteValidator.validate({ changes: [{ path: "content/faq/home.json", type: "faq", content: { items: [{ q: "Where are you based?", a: "Acme is a printing studio based in Jaipur that serves small businesses across the city and nearby towns." }] } }], verifiedLocations: ["Jaipur"] }).passed, true, "a verified location passes");
assert.equal(siteValidator.validate({ changes: [] }).passed, false);

// The WordPress validator still behaves exactly as before.
const wp = new SeoPrePublishValidator().validate({ proposal: { targetUrl: "https://x.example/", proposed: { title: "Brochure Printing in Jaipur | ABizCreator", metaDescription: "Professional brochure printing in Jaipur for businesses, events and marketing campaigns. Request a quote today." } }, currentPage: { url: "https://x.example/" }, verifiedServices: ["brochure printing"], verifiedLocations: ["Jaipur"] });
assert.equal(wp.passed, true); assert.equal(wp.checks.length, 12);

console.log(`SEO AEO/GEO self-test passed (${expectedCodes.length} finding codes, opportunities, 5 payload validators)`);
