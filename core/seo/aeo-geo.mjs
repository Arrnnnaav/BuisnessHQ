import { readFileSync } from "node:fs";

// AEO / GEO checks (spec R7, docs/superpowers/specs/2026-09-25-git-site-connector-design.md).
// Kept apart from the classic auditor findings so the existing codes and page score stay
// unchanged. Page checks are pure functions of (url, html). Site checks take bodies that
// were already fetched (llms.txt, robots.txt, sitemap.xml), so they are pure as well.

const rulesFile = JSON.parse(readFileSync(new URL("./rules/aeo-geo.json", import.meta.url), "utf8"));
export const AEO_GEO_RULES = Object.freeze(rulesFile.rules.map((rule) => Object.freeze({ ...rule })));
export const AI_CRAWLERS = Object.freeze([...rulesFile.aiCrawlers]);
const RULE = Object.fromEntries(AEO_GEO_RULES.map((rule) => [rule.code, rule]));
const SEVERITY_WEIGHT = { high: 20, medium: 10, low: 5 };

const text = (html) => String(html).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const wordsIn = (value) => String(value ?? "").split(/\s+/).filter(Boolean).length;
const finding = (code, message, extra = {}) => ({ severity: RULE[code].severity, code, category: RULE[code].category, fixType: RULE[code].fixType, message: message ?? RULE[code].message, ...extra });
const ORG_TYPES = new Set(["organization", "person", "localbusiness", "professionalservice", "store", "corporation", "onlinebusiness", "educationalorganization", "ngo", "restaurant"]);
const ARTICLE_TYPES = new Set(["article", "blogposting", "newsarticle", "techarticle"]);
const typesOf = (node) => [node?.["@type"]].flat().filter((value) => typeof value === "string").map((value) => value.toLowerCase());

export const aeoGeoScore = (findings) => Math.max(0, 100 - findings.reduce((total, item) => total + (SEVERITY_WEIGHT[item.severity] ?? 0), 0));

// Returns typed nodes (including @graph members) plus a list of structural problems.
export const extractJsonLd = (html) => {
  const nodes = []; const problems = [];
  for (const [, raw] of String(html).matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed;
    try { parsed = JSON.parse(raw.trim()); } catch { problems.push("JSON-LD block does not parse"); continue; }
    for (const top of [parsed].flat()) {
      if (!top || typeof top !== "object" || Array.isArray(top)) { problems.push("JSON-LD block is not an object"); continue; }
      const context = top["@context"];
      const contextOk = typeof context === "string" ? /schema\.org/i.test(context) : Boolean(context && typeof context === "object");
      if (!contextOk) problems.push("JSON-LD block lacks a schema.org @context");
      if (Array.isArray(top["@graph"])) {
        for (const node of top["@graph"]) { if (typesOf(node).length) nodes.push(node); else problems.push("JSON-LD @graph node lacks @type"); }
      } else if (typesOf(top).length) nodes.push(top);
      else problems.push("JSON-LD block lacks @type");
    }
  }
  return { nodes, problems };
};

// A question heading (h2–h4 ending in "?") and the word count of the first paragraph that
// follows it, before the next heading.
export const questionBlocks = (html) => {
  const source = String(html);
  const headings = [...source.matchAll(/<h([2-4])[^>]*>([\s\S]*?)<\/h\1>/gi)].map((item) => ({ text: text(item[2]), end: item.index + item[0].length }));
  return headings.filter((heading) => heading.text.endsWith("?")).map((heading) => {
    const rest = source.slice(heading.end); const next = rest.search(/<h[1-6][\s>]/i); const section = next === -1 ? rest : rest.slice(0, next);
    const paragraph = section.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    return { question: heading.text, answerWords: paragraph ? wordsIn(text(paragraph[1])) : 0 };
  });
};

export const analyzeAeoGeo = (url, html) => {
  const findings = []; const { nodes, problems } = extractJsonLd(html);
  const types = new Set(nodes.flatMap(typesOf));
  const path = (() => { try { return new URL(url).pathname; } catch { return "/"; } })();
  if (problems.length) findings.push(finding("invalid-jsonld", `${problems.length} JSON-LD problem(s): ${[...new Set(problems)].join("; ")}`));
  const orgNodes = nodes.filter((node) => typesOf(node).some((type) => ORG_TYPES.has(type)));
  if ((path === "/" || path === "") && !orgNodes.length) findings.push(finding("missing-org-schema"));
  const questions = questionBlocks(html);
  if (questions.length && !types.has("faqpage")) findings.push(finding("missing-faq-schema", `${questions.length} question heading(s) have no optional FAQPage markup`));
  const unanswered = questions.filter((item) => item.answerWords === 0);
  if (unanswered.length) findings.push(finding("no-answer-first-block", `${unanswered.length} question heading(s) have no direct answer paragraph`, { questions: unanswered.map((item) => item.question) }));
  const articleNodes = nodes.filter((node) => typesOf(node).some((type) => ARTICLE_TYPES.has(type)));
  const blogPost = /\/(blog|posts?|articles?|news|insights)\/[^/]+/i.test(path) || /<meta[^>]+property=["']og:type["'][^>]+content=["']article["']/i.test(html);
  if (blogPost && !articleNodes.length) findings.push(finding("missing-article-schema"));
  if (orgNodes.some((node) => ![node.sameAs].flat().filter(Boolean).length)) findings.push(finding("missing-sameas-entities"));
  if (blogPost || articleNodes.length) {
    const schemaAuthor = articleNodes.some((node) => [node.author].flat().filter(Boolean).length);
    const markupAuthor = /<meta[^>]+name=["']author["'][^>]+content=["'][^"']+["']/i.test(html) || /\brel=["']author["']/i.test(html) || /\bitemprop=["']author["']/i.test(html);
    if (!schemaAuthor && !markupAuthor) findings.push(finding("missing-author-eeat"));
  }
  return findings;
};

// robots.txt: a named group for the agent wins, otherwise "*". The crawler counts as
// blocked when its group disallows the whole site and does not re-allow the root.
const robotsGroups = (robotsTxt) => {
  const groups = []; let current = null; let lastWasAgent = false;
  for (const rawLine of String(robotsTxt ?? "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim(); if (!line) continue;
    const separator = line.indexOf(":"); if (separator === -1) continue;
    const key = line.slice(0, separator).trim().toLowerCase(); const value = line.slice(separator + 1).trim();
    if (key === "user-agent") { if (!lastWasAgent || !current) { current = { agents: [], rules: [] }; groups.push(current); } current.agents.push(value.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (current && (key === "allow" || key === "disallow")) current.rules.push({ key, value });
  }
  return groups;
};
export const robotsBlocksAgent = (robotsTxt, agent) => {
  const groups = robotsGroups(robotsTxt);
  const named = groups.filter((group) => group.agents.includes(agent.toLowerCase()));
  const rules = (named.length ? named : groups.filter((group) => group.agents.includes("*"))).flatMap((group) => group.rules);
  return rules.some((rule) => rule.key === "disallow" && ["/", "/*"].includes(rule.value)) && !rules.some((rule) => rule.key === "allow" && ["/", "/*"].includes(rule.value));
};
// Accepts the UIBuilder crawlers.json shape { default, bots: { GPTBot: true, ... } },
// { allow: [...] }, or { GPTBot: "allow" | "block", ... }. With no policy, every known AI
// crawler is treated as allowed.
export const allowedCrawlers = (policy) => {
  if (Array.isArray(policy?.allow)) return policy.allow.map(String);
  if (policy?.bots && typeof policy.bots === "object") {
    const fallback = policy.default !== false;
    const named = Object.entries(policy.bots).filter(([, value]) => value === true).map(([bot]) => bot);
    return [...new Set([...named, ...(fallback ? AI_CRAWLERS.filter((bot) => !(bot in policy.bots)) : [])])];
  }
  const source = policy?.crawlers && typeof policy.crawlers === "object" ? policy.crawlers : policy;
  if (source && typeof source === "object" && !Array.isArray(source)) {
    const entries = Object.entries(source).filter(([, value]) => typeof value === "string");
    if (entries.length) return entries.filter(([, value]) => value === "allow").map(([bot]) => bot);
  }
  return [...AI_CRAWLERS];
};

export const analyzeSiteSignals = ({ llmsTxt = null, robotsTxt = null, sitemapXml = null, crawlerPolicy } = {}) => {
  const findings = [];
  if (!String(llmsTxt ?? "").trim()) findings.push(finding("missing-llms-txt"));
  const blocked = robotsTxt == null || crawlerPolicy == null ? [] : allowedCrawlers(crawlerPolicy).filter((agent) => robotsBlocksAgent(robotsTxt, agent));
  if (blocked.length) findings.push(finding("ai-crawlers-blocked", `robots.txt blocks ${blocked.join(", ")}, which your policy allows`, { crawlers: blocked }));
  if (!String(sitemapXml ?? "").trim()) findings.push(finding("missing-sitemap"));
  return findings;
};
