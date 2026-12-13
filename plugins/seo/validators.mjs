import { createHash } from "node:crypto";

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const result = (code, passed, message) => ({ code, passed, message });
const words = (value) => String(value ?? "").toLowerCase().match(/[a-z0-9₹$]+/g) ?? [];

export class SeoPrePublishValidator {
  validate({ proposal, currentPage, verifiedServices = [], verifiedLocations = [], knownPrices = [] }) {
    const title = String(proposal.proposed.title ?? "").trim(); const meta = String(proposal.proposed.metaDescription ?? "").trim(); const combined = `${title} ${meta}`;
    const checks = [
      result("target-url", proposal.targetUrl === currentPage.url, "Target URL matches the snapshotted page"),
      result("title-length", title.length >= 25 && title.length <= 65, `Title length is ${title.length}; required 25–65`),
      result("meta-length", meta.length >= 70 && meta.length <= 170, `Meta description length is ${meta.length}; required 70–170`),
      result("canonical-preserved", !proposal.proposed.canonical || proposal.proposed.canonical === currentPage.canonical, "Canonical is unchanged"),
      result("indexing-preserved", !/noindex/i.test(proposal.proposed.robots ?? ""), "No accidental noindex directive"),
      result("h1-preserved", proposal.proposed.h1 == null, "V1 cannot modify H1"),
      result("service-grounded", verifiedServices.some((service) => combined.toLowerCase().includes(service.toLowerCase())), "At least one verified service supports the proposal"),
      result("location-grounded", !/jaipur|india|rajasthan/i.test(combined) || verifiedLocations.some((location) => combined.toLowerCase().includes(location.toLowerCase())), "Location claims are verified"),
      result("no-invented-price", !/[₹$€£]\s*\d|\b\d+(?:\.\d+)?\s*(?:rupees|inr|usd)\b/i.test(combined) || knownPrices.some((price) => combined.includes(String(price))), "No unverified pricing claim"),
      result("no-guarantee", !/guaranteed|best in|number\s*1|#1|instant results|100%/i.test(combined), "No unsupported guarantee or superiority claim"),
      result("no-keyword-stuffing", Math.max(0, ...Object.values(words(combined).reduce((counts, word) => ({ ...counts, [word]: (counts[word] ?? 0) + 1 }), {}))) <= 4, "No term repeats more than four times"),
      result("payload-fields", Object.keys(proposal.proposed).every((key) => ["title", "metaDescription", "canonical", "robots"].includes(key)), "Only V1 SEO fields are present"),
    ];
    return { passed: checks.every((check) => check.passed), checks, riskScore: checks.filter((check) => !check.passed).length * 10, proposalHash: digest(proposal.proposed), validatedAt: new Date().toISOString() };
  }
}

export class SeoPostPublishVerifier {
  verify({ approvedPayload, approvedPayloadHash, stagingDraft, productionBefore, productionAfter }) {
    const checks = [
      result("draft-exists", Boolean(stagingDraft?.id), "Staging draft exists"),
      result("draft-status", stagingDraft?.status === "draft", "WordPress status is draft"),
      result("title-match", stagingDraft?.title === approvedPayload.title, "Returned title matches approved payload"),
      result("meta-match", stagingDraft?.metaDescription === approvedPayload.metaDescription, "Returned meta description matches approved payload"),
      result("approved-hash", digest(approvedPayload) === approvedPayloadHash, "Published payload is the exact approved version"),
      result("ownership", stagingDraft?.managed === true && Boolean(stagingDraft?.experimentId), "Draft carries BusinessOS ownership markers"),
      result("production-unchanged", productionBefore.hash === productionAfter.hash, "Production fingerprint is unchanged"),
    ];
    return { passed: checks.every((check) => check.passed), checks, verifiedAt: new Date().toISOString() };
  }
}

export const payloadHash = digest;

// ---- Git-site payloads (spec R7, "Validation") --------------------------------------
// Each change is { path, type, content } where content is the complete new file (a string,
// or an object for the JSON types). The WordPress validate() above is untouched; these
// checks run per payload type and then apply the same grounding rules to every string the
// change would publish.
export const SITE_PAYLOAD_TYPES = Object.freeze(["meta", "jsonld", "faq", "llms_txt", "crawler_policy"]);
export const KNOWN_SCHEMA_TYPES = Object.freeze(["Organization", "Person", "LocalBusiness", "ProfessionalService", "Store", "Corporation", "OnlineBusiness", "Restaurant", "WebSite", "WebPage", "AboutPage", "ContactPage", "CollectionPage", "FAQPage", "Question", "Answer", "Article", "BlogPosting", "NewsArticle", "TechArticle", "BreadcrumbList", "ListItem", "Product", "Offer", "AggregateOffer", "Service", "HowTo", "Event", "Review", "AggregateRating", "ImageObject", "VideoObject", "PostalAddress", "GeoCoordinates", "ContactPoint", "OpeningHoursSpecification", "SiteNavigationElement", "SearchAction", "SoftwareApplication", "Course", "Brand"]);
const LLMS_TXT_MAX_BYTES = 50 * 1024;
const META_FIELDS = new Set(["title", "description", "canonical", "robots", "og"]);
const parseJson = (content) => { if (content && typeof content === "object") return { value: content }; try { return { value: JSON.parse(String(content ?? "")) }; } catch (error) { return { error: error.message }; } };
const strings = (value) => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings) : value && typeof value === "object" ? Object.entries(value).filter(([key]) => !key.startsWith("@") && key !== "_doc").flatMap(([, item]) => strings(item)) : [];
const typeNames = (node) => [node?.["@type"]].flat().filter((item) => typeof item === "string");

const metaChecks = (content, current) => {
  const parsed = parseJson(content); if (parsed.error) return [result("meta-json", false, `routes.json does not parse: ${parsed.error}`)];
  const routes = parsed.value; if (!routes || typeof routes !== "object" || Array.isArray(routes)) return [result("meta-shape", false, "routes.json must be an object keyed by route")];
  const before = parseJson(current).value ?? {};
  // Only routes this change touches are length-checked, so untouched routes never block a fix.
  const changed = Object.keys(routes).filter((route) => JSON.stringify(routes[route]) !== JSON.stringify(before[route]));
  const checks = [
    result("meta-routes", Object.keys(routes).every((route) => route.startsWith("/")), "Every key is a route beginning with /"),
    result("meta-no-route-removed", Object.keys(before).every((route) => route in routes), "No existing route is removed"),
    result("meta-fields", Object.values(routes).every((entry) => entry && typeof entry === "object" && Object.keys(entry).every((key) => META_FIELDS.has(key))), "Only title, description, canonical, robots and og are present"),
  ];
  for (const route of changed) {
    const entry = routes[route] ?? {}; const title = String(entry.title ?? "").trim(); const description = String(entry.description ?? "").trim();
    checks.push(result(`title-length:${route}`, title.length >= 25 && title.length <= 65, `${route} title length is ${title.length}; required 25–65`));
    checks.push(result(`meta-length:${route}`, description.length >= 70 && description.length <= 170, `${route} description length is ${description.length}; required 70–170`));
    checks.push(result(`canonical-preserved:${route}`, !before[route] || (entry.canonical ?? null) === (before[route].canonical ?? null), `${route} canonical is unchanged`));
    checks.push(result(`indexing-preserved:${route}`, !/noindex/i.test(entry.robots ?? "") || /noindex/i.test(before[route]?.robots ?? ""), `${route} gains no noindex directive`));
    checks.push(result(`no-keyword-stuffing:${route}`, Math.max(0, ...Object.values(words(`${title} ${description}`).reduce((counts, word) => ({ ...counts, [word]: (counts[word] ?? 0) + 1 }), {}))) <= 4, `${route} repeats no term more than four times`));
  }
  return checks;
};
const jsonldChecks = (content) => {
  const parsed = parseJson(content); if (parsed.error) return [result("jsonld-json", false, `JSON-LD does not parse: ${parsed.error}`)];
  const node = parsed.value; const isObject = node && typeof node === "object" && !Array.isArray(node);
  const nodes = isObject && Array.isArray(node["@graph"]) ? node["@graph"] : [node];
  return [
    result("jsonld-object", isObject, "JSON-LD is a single object"),
    result("jsonld-context", isObject && /^https?:\/\/schema\.org\/?$/i.test(String(node["@context"] ?? "")), "@context is schema.org"),
    result("jsonld-type", nodes.length > 0 && nodes.every((item) => typeNames(item).length && typeNames(item).every((type) => KNOWN_SCHEMA_TYPES.includes(type))), "Every node has a known schema.org @type"),
  ];
};
const faqItems = (value) => (Array.isArray(value) ? value : value?.items ?? value?.mainEntity ?? []).map((item) => ({ question: String(item?.q ?? item?.question ?? item?.name ?? "").trim(), answer: String(item?.a ?? item?.answer ?? item?.acceptedAnswer?.text ?? "").trim() }));
const faqChecks = (content) => {
  const parsed = parseJson(content); if (parsed.error) return [result("faq-json", false, `FAQ does not parse: ${parsed.error}`)];
  const items = faqItems(parsed.value); const questions = items.map((item) => item.question.toLowerCase());
  return [
    result("faq-items", items.length > 0 && items.length <= 30, `FAQ has ${items.length} item(s); required 1–30`),
    result("faq-questions", items.every((item) => item.question.length >= 5 && item.question.endsWith("?")), "Every question is a question ending in ?"),
    result("faq-answers", items.every((item) => { const count = item.answer.split(/\s+/).filter(Boolean).length; return count >= 10 && count <= 300; }), "Every answer has 10–300 words"),
    result("faq-unique", new Set(questions).size === questions.length, "No duplicate questions"),
  ];
};
const llmsChecks = (content) => {
  const body = typeof content === "string" ? content : "";
  return [
    result("llms-text", typeof content === "string", "llms.txt is plain text"),
    result("llms-h1", /^#\s+\S/.test(body.replace(/^\uFEFF/, "").trimStart()), "llms.txt starts with an H1"),
    result("llms-size", Buffer.byteLength(body, "utf8") < LLMS_TXT_MAX_BYTES, `llms.txt is ${Buffer.byteLength(body, "utf8")} bytes; required under 50 KB`),
    result("llms-no-html", !/<script|<iframe|<html/i.test(body), "llms.txt contains no HTML"),
  ];
};
const crawlerChecks = (content) => {
  const parsed = parseJson(content); if (parsed.error) return [result("crawler-json", false, `Crawler policy does not parse: ${parsed.error}`)];
  const policy = parsed.value; const isObject = policy && typeof policy === "object" && !Array.isArray(policy);
  const bots = isObject ? (policy.bots ?? policy.crawlers ?? null) : null;
  return [
    result("crawler-object", isObject && bots && typeof bots === "object" && !Array.isArray(bots), "Policy is an object with a bots map"),
    result("crawler-values", Boolean(bots) && Object.entries(bots).every(([name, value]) => /^[A-Za-z0-9._-]{2,64}$/.test(name) && (typeof value === "boolean" || ["allow", "block"].includes(value))), "Each bot maps to true/false (or allow/block)"),
    result("crawler-default", !isObject || policy.default === undefined || typeof policy.default === "boolean", "default is a boolean"),
    result("crawler-paths", !isObject || policy.disallowPaths === undefined || (Array.isArray(policy.disallowPaths) && policy.disallowPaths.every((path) => typeof path === "string" && path.startsWith("/") && path !== "/")), "disallowPaths are specific paths, never the whole site"),
  ];
};
const TYPE_CHECKS = { meta: metaChecks, jsonld: jsonldChecks, faq: faqChecks, llms_txt: llmsChecks, crawler_policy: crawlerChecks };

export const validateSitePayload = ({ type, content, current }) => {
  if (!TYPE_CHECKS[type]) return [result("payload-type", false, `Unsupported payload type '${type}'`)];
  return TYPE_CHECKS[type](content, current);
};

export class SiteChangeValidator {
  // changes: [{ path, type, content, current? }]. Grounding mirrors the WordPress rules:
  // no unverified locations, prices, or guarantees in anything that would be published.
  validate({ changes = [], verifiedLocations = [], knownPrices = [] }) {
    const checks = [result("changes-present", Array.isArray(changes) && changes.length > 0 && changes.length <= 20, "Between 1 and 20 file changes")];
    const paths = changes.map((change) => change?.path);
    checks.push(result("changes-unique", new Set(paths).size === paths.length, "Each file is changed at most once"));
    for (const change of changes) {
      const prefix = change?.path ?? "?";
      for (const check of validateSitePayload(change ?? {})) checks.push({ ...check, code: `${prefix}#${check.code}` });
      const parsed = change?.type === "llms_txt" ? { value: change.content } : parseJson(change?.content);
      const before = change?.type === "llms_txt" ? change?.current ?? "" : parseJson(change?.current).value;
      // Only text this change introduces is grounded, so pre-existing copy never blocks a fix.
      const beforeText = new Set(strings(before)); const introduced = strings(parsed.value).filter((item) => !beforeText.has(item)).join(" ");
      checks.push(result(`${prefix}#location-grounded`, !/jaipur|india|rajasthan/i.test(introduced) || verifiedLocations.some((location) => introduced.toLowerCase().includes(String(location).toLowerCase())), "Location claims are verified"));
      checks.push(result(`${prefix}#no-invented-price`, !/[₹$€£]\s*\d|\b\d+(?:\.\d+)?\s*(?:rupees|inr|usd)\b/i.test(introduced) || knownPrices.some((price) => introduced.includes(String(price))), "No unverified pricing claim"));
      checks.push(result(`${prefix}#no-guarantee`, !/guaranteed|best in|number\s*1|#1|instant results|100%/i.test(introduced), "No unsupported guarantee or superiority claim"));
    }
    return { passed: checks.every((check) => check.passed), checks, riskScore: checks.filter((check) => !check.passed).length * 10, proposalHash: digest(changes.map(({ path, type, content }) => ({ path, type, content }))), validatedAt: new Date().toISOString() };
  }
}
