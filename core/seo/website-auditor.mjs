import { isIP } from "node:net";
import { lookup as lookupCallback } from "node:dns";
import { promisify } from "node:util";
import { guardedFetch, isSafeIpAddress } from "guarded-fetch";
import { aeoGeoScore, analyzeAeoGeo, analyzeSiteSignals } from "./aeo-geo.mjs";

export { AEO_GEO_RULES, AI_CRAWLERS, analyzeAeoGeo, analyzeSiteSignals, extractJsonLd, robotsBlocksAgent } from "./aeo-geo.mjs";

const lookup = promisify(lookupCallback);
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const match = (html, pattern) => html.match(pattern)?.[1]?.trim() ?? "";
const noindex = (value) => /(?:^|[,\s])(?:noindex|none)(?=$|[,\s])/i.test(value);
const metaNoindex = (html) => [...html.matchAll(/<meta\b[^>]*>/gi)].some(([tag]) => {
  const name = match(tag, /\bname\s*=\s*["']([^"']+)["']/i).toLowerCase();
  const content = match(tag, /\bcontent\s*=\s*["']([^"']+)["']/i);
  return ["robots", "googlebot"].includes(name) && noindex(content);
});
const headerNoindex = (value) => String(value ?? "").split(",").some((directive) => {
  const [agent, rule] = directive.includes(":") ? directive.split(/:(.*)/s, 2) : ["", directive];
  return ["", "googlebot"].includes(agent.trim().toLowerCase()) && noindex(rule.trim());
});
const readLimitedText = async (response) => {
  const chunks = []; let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > 5_000_000) throw new Error("Website page is too large to audit safely");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
};

export class WebsiteAuditor {
  constructor({ fetchImpl = guardedFetch, lookupImpl = lookup } = {}) { this.fetch = fetchImpl; this.lookupImpl = lookupImpl; }
  async validateUrl(value) { const url = new URL(value); if (!["http:", "https:"].includes(url.protocol)) throw new Error("Website URL must use HTTP or HTTPS"); if (["localhost", "0.0.0.0"].includes(url.hostname)) throw new Error("Private/local website targets are not allowed"); const host = url.hostname.replace(/^\[(.*)\]$/, "$1"); const addresses = isIP(host) ? [{ address: host }] : await this.lookupImpl(host, { all: true }); if (!addresses.length || addresses.some(({ address }) => !isSafeIpAddress(address))) throw new Error("Private/local website targets are not allowed"); return url; }
  // Network failures surface to a business owner, so they are translated. "getaddrinfo
  // ENOTFOUND" is not a sentence anyone should have to read to learn their address is
  // wrong.
  #explain(error, url) {
    const host = (() => { try { return new URL(url).hostname; } catch { return url; } })();
    const code = error?.cause?.code ?? error?.code ?? "";
    if (code === "ENOTFOUND" || /ENOTFOUND/.test(error?.message ?? "")) return new Error(`We could not find a website at ${host}. Check the address in your Business Profile.`);
    if (code === "ECONNREFUSED") return new Error(`${host} refused the connection. The site may be down.`);
    if (code === "CERT_HAS_EXPIRED" || /certificate/i.test(error?.message ?? "")) return new Error(`${host} has a security certificate problem, so we stopped rather than trust it.`);
    if (error?.name === "TimeoutError" || /timeout/i.test(error?.message ?? "")) return new Error(`${host} took too long to respond.`);
    return error;
  }

  async fetchPage(url) {
    try {
      return await this.fetchPageRaw(url);
    } catch (error) { throw this.#explain(error, url); }
  }

  async fetchPageRaw(url) {
    let current = url;
    for (let hop = 0; hop < 5; hop++) {
      await this.validateUrl(current);
      const response = await this.fetch(current, { redirect: "manual", followRedirects: false, headers: { "user-agent": "BusinessOS-SEO-Auditor/1.0" }, signal: AbortSignal.timeout(15000) });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) throw new Error(`Redirect ${response.status} has no location`);
        current = new URL(location, current).href;
        continue;
      }
      if (!response.ok) throw new Error(`Website returned HTTP ${response.status}`);
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("text/html")) throw new Error("Website did not return HTML");
      const html = await readLimitedText(response);
      return { finalUrl: response.url || current, html, status: response.status, xRobotsTag: response.headers.get("x-robots-tag") ?? "" };
    }
    throw new Error("Website redirected too many times");
  }
  analyze(url, html, { xRobotsTag = "" } = {}) {
    const title = match(html, /<title[^>]*>([\s\S]*?)<\/title>/i); const description = match(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || match(html, /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i); const h1s = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((item) => text(item[1])); const canonical = match(html, /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i); const hasLocalBusinessSchema = /["']@type["']\s*:\s*["'](?:LocalBusiness|ProfessionalService|Store)["']/i.test(html); const images = [...html.matchAll(/<img\b[^>]*>/gi)].map((item) => item[0]); const missingAlt = images.filter((image) => !/\balt=["'][^"']+["']/i.test(image)).length; const wordCount = text(html).split(/\s+/).filter(Boolean).length; const findings = [];
    if (!title) findings.push({ severity: "high", code: "missing-title", message: "Page has no title tag" }); else if (title.length < 25 || title.length > 65) findings.push({ severity: "info", code: "title-length", message: `Title has ${title.length} characters; review clarity and relevance, not a fixed ranking length` });
    if (metaNoindex(html) || headerNoindex(xRobotsTag)) findings.push({ severity: "high", code: "noindex", message: "Page requests exclusion from Google Search; confirm this is intentional" });
    if (!description) findings.push({ severity: "medium", code: "missing-description", message: "Page has no meta description; Google may generate a snippet from page content" }); else if (description.length < 70 || description.length > 170) findings.push({ severity: "info", code: "description-length", message: `Description has ${description.length} characters; review its usefulness as a snippet` });
    if (h1s.length !== 1) findings.push({ severity: "info", code: "h1-count", message: `Page has ${h1s.length} H1 headings; review whether the content has a clear structure` });
    if (!canonical) findings.push({ severity: "low", code: "missing-canonical", message: "Canonical URL is missing" });
    if (missingAlt) findings.push({ severity: "medium", code: "missing-image-alt", message: `${missingAlt} image(s) lack descriptive alt text` });
    if (wordCount < 250) findings.push({ severity: "info", code: "thin-content", message: `Page has approximately ${wordCount} words; review whether it answers its visitors' needs` });
    // AEO/GEO findings are reported separately so the classic findings and score stay stable.
    const aeoGeoFindings = analyzeAeoGeo(url, html);
    return { url, title, description, h1s, canonical, hasLocalBusinessSchema, imageCount: images.length, missingAlt, wordCount, findings, score: Math.max(0, 100 - findings.reduce((total, finding) => total + ({ high: 20, medium: 10, low: 5 }[finding.severity] ?? 0), 0)), aeoGeoFindings, aeoGeoScore: aeoGeoScore(aeoGeoFindings) };
  }
  // Site-level AEO/GEO inputs. A missing file is a finding, not an error, so every failure
  // resolves to null. An HTML 200 for /llms.txt (an SPA catch-all) counts as absent.
  async fetchText(url) {
    try {
      let current = url;
      for (let hop = 0; hop < 4; hop += 1) {
        await this.validateUrl(current);
        const response = await this.fetch(current, { redirect: "manual", followRedirects: false, headers: { "user-agent": "BusinessOS-SEO-Auditor/1.0" }, signal: AbortSignal.timeout(15000) });
        if (response.status >= 300 && response.status < 400) { const location = response.headers.get("location"); if (!location) return null; current = new URL(location, current).href; continue; }
        if (!response.ok) return null;
        if (/text\/html/i.test(response.headers.get("content-type") ?? "")) return null;
        return await readLimitedText(response);
      }
      return null;
    } catch { return null; }
  }
  async auditSiteSignals(siteUrl, { crawlerPolicy, now } = {}) {
    const origin = (await this.validateUrl(siteUrl)).origin;
    const [llmsTxt, robotsTxt, sitemapXml] = await Promise.all([this.fetchText(`${origin}/llms.txt`), this.fetchText(`${origin}/robots.txt`), this.fetchText(`${origin}/sitemap.xml`)]);
    return { origin, llmsTxtPresent: Boolean(String(llmsTxt ?? "").trim()), robotsTxtPresent: robotsTxt != null, sitemapPresent: sitemapXml != null, findings: analyzeSiteSignals({ llmsTxt, robotsTxt, sitemapXml, crawlerPolicy, now }) };
  }
  // The classic crawl plus the site-level AEO/GEO checks, merged into one report.
  async auditSiteAeoGeo(startUrl, { maxPages = 10, crawlerPolicy, now } = {}) {
    const result = await this.auditSite(startUrl, { maxPages });
    const site = await this.auditSiteSignals(result.startUrl, { crawlerPolicy, now });
    const aeoGeoFindings = [...site.findings.map((item) => ({ ...item, url: site.origin })), ...result.pages.flatMap((page) => (page.aeoGeoFindings ?? []).map((item) => ({ ...item, url: page.url })))];
    return { ...result, site, aeoGeoFindings, aeoGeoScore: aeoGeoScore(aeoGeoFindings) };
  }
  async auditSite(startUrl, { maxPages = 10 } = {}) {
    const start = await this.validateUrl(startUrl).catch((error) => { throw this.#explain(error, startUrl); });
    // shortcut: inspect at most 250 unique links per crawl; use a budgeted crawler for larger sites.
    const origin = start.origin; const queue = [start.href]; const seen = new Set(queue); const pages = [];
    const pageLimit = Math.min(Math.max(maxPages, 1), 25);
    while (queue.length && pages.length < pageLimit) {
      const current = queue.shift();
      try {
        const { finalUrl, html, xRobotsTag } = await this.fetchPage(current);
        pages.push(this.analyze(finalUrl, html, { xRobotsTag }));
        for (const item of html.matchAll(/<a\b[^>]+href=["']([^"'#]+)["']/gi)) {
          let link;
          try { link = new URL(item[1], finalUrl); } catch { continue; }
          link.hash = "";
          if (link.origin === origin && !seen.has(link.href) && seen.size < 250) { seen.add(link.href); queue.push(link.href); }
        }
      } catch (error) { pages.push({ url: current, score: 0, findings: [{ severity: "high", code: "fetch-failed", message: error.message }] }); }
    }
    const totalFindings = pages.flatMap((page) => page.findings);
    return { id: crypto.randomUUID(), startUrl: start.href, pages, pagesAudited: pages.length, averageScore: pages.length ? Math.round(pages.reduce((total, page) => total + page.score, 0) / pages.length) : 0, findings: totalFindings, externalEffects: false, createdAt: new Date().toISOString() };
  }
}
