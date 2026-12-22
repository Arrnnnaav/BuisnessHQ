# SEO, AEO, GEO and AI visibility product plan

Date: 2026-10-12. Scope: BusinessOS for many small businesses.

2026-10-16 accuracy update: Google’s [generative AI search guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) prioritizes original, useful, first-hand content, appropriate local/product details and useful images/video. Its [SEO starter guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide) explicitly says no technique automatically ranks a site first. BusinessOS now avoids turning a healthy Search Console query into a fabricated opportunity, does not infer cannibalization or wrong intent solely from two URLs, and treats fixed title/description/word counts as review hints. The practical loop is: verify indexability and site facts → inspect Search Console demand and affected pages → publish a genuinely useful, original improvement with owner approval → compare like-for-like impressions, clicks and business outcomes. No rank-one guarantee or synthetic visibility score is sold.

The crawl now flags HTML `robots`/`googlebot` noindex tags and HTTP `X-Robots-Tag` noindex directives for owner review. [Google's noindex guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing) treats both as exclusion controls. Redirect chains are bounded and each destination is checked against the crawler's private-address policy.

Harvey review: [ethanplusai/harvey](https://github.com/ethanplusai/harvey) is an MIT-licensed sales prospecting and email agent, not a search-ranking system. Its useful pattern is source-backed observations with confidence, confirmed signal catalog, cost estimate before paid discovery, and an approval/opt-out gate. BusinessOS now accepts Harvey's [export CSV schema](https://github.com/ethanplusai/harvey/blob/main/harvey/export.py) in the CRM. It imports only verified/risky email rows as owner-reviewed contacts, deduplicates email addresses per tenant, and records source, score and email status. This is manual file intake; no Harvey agent runs, messages are sent or ChatGPT sessions are shared. A future live connector would need a reviewed identity, provenance and consent model.

## Evidence reviewed

The [owner resource review](OWNER_RESOURCE_REVIEW_2026-10-12.md) covers all 36 still images and sampled frames from the three videos in `D:/PHOTO/new/seo aeo geo llmo`. Themes include site audits and fixes, buyer-question tracking, citations, content briefs, original evidence, local profiles, reporting and external data providers. A screenshot is a product idea, not proof of a result, a provider contract or permission to copy software.

Current primary-source comparison:

| Capability competitors sell | BusinessOS today | Next responsible build |
|---|---|---|
| [Semrush AI Visibility](https://www.semrush.com/kb/1493-ai-visibility-toolkit): prompt tracking, competitor gaps, sentiment, reports and site audit | Site audit, saved buyer-question watchlist, manual observations and a seven-day evidence summary | Licensed/provider-backed repeated checks and competitors with identical sampling context |
| [Ahrefs Brand Radar](https://help.ahrefs.com/en/articles/15501968-ai-visibility-metrics): mentions, citations, impressions and share of voice | Owner-recorded mention, correctness and citation URLs | Verified source ingestion and transparent denominators; do not call manual samples market share or impressions |
| Website and answer optimization | Public crawl, Search Console snapshot, grounded opportunities, exact approval, Git PR/preview/publish/revert code, WordPress staging drafts | Named staging-site acceptance, deployment receipts and actual before/after measurements |
| Content authority and original research | Verified Company Brain facts and catalog references | Evidence-bound briefs, source citations, rights/claim review and UIBuilder change receipts |

Google says its AI Search features need the same indexable, useful content foundations as Search; there is no special AI markup requirement. It does not use `llms.txt` for Google Search visibility, [FAQ rich results have been removed](https://developers.google.com/search/updates), and truthful `<lastmod>` dates reflect significant changes, not a freshness target. Google-Extended is a Gemini control and [does not affect Google Search ranking](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers). The auditor now treats optional `llms.txt`, FAQ and entity suggestions as informational, removes the 40–60-word answer rule, and flags a sitemap only when absent at the checked path. See [Google AI Search guidance](https://developers.google.com/search/docs/appearance/ai-features) and [sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).

## Current operating loop

1. Owner verifies business, service, location and product facts in Company Brain and connects a client-owned website.
2. Site Auditor collects public page evidence and Search Console data when configured. Heuristic checks are *not* rankings or AI visibility.
3. Opportunity Engine links a finding to its page, source and verified facts. Optional suggestions have low priority.
4. Proposal Writer can draft narrow title/meta changes with the chosen AI provider. Deterministic validators and Needs You approval bind the exact payload.
5. Website changes use the site manifest and reviewed PR/preview/publish/revert flow. UIBuilder handles broader layout, pages and content through its separate gated workflow; the automatic bridge remains unbuilt.
6. The owner saves buyer questions and records actual results with engine, locale, session, timestamp, citations and unknown values. Evidence Analyst builds a seven-day snapshot from those observations; it makes no causal or market-share claim.

## Agents, workers and skills

| Role | Implemented boundary | Next behavior and required gate |
|---|---|---|
| Site Auditor | Public crawl, technical/answer checks; read only | Scheduled bounded crawl with change detection and failure alerts |
| Evidence Analyst | Saved question set and deterministic seven-day report over owner-recorded samples | Provider-backed collection with source receipts, sampling/cost limits and tenant consent |
| Opportunity Prioritizer | Search Console and audit classifications with source hashes | Rank by verified business value, effort and confidence; no invented traffic forecasts |
| Fact and Claim Reviewer | Company Brain records plus SEO payload validators | Check each proposed claim against a verified fact and escalate uncertain language |
| Proposal Writer | Narrow AI-generated title/meta draft, validation and owner approval | Evidence-bound FAQ/page/content briefs routed to UIBuilder or a supported CMS |
| Release Steward | Pinned payload, separate publish gate, verification and revert code | Named live-site receipts, deploy failure handling and operator reconciliation |
| Measurement Worker | Manual observations and current comparisons | Durable recurring jobs, paired windows, Search Console/analytics/lead outcomes and honest unknowns |

The seeded `seo-growth` package is a capability contract, not an autonomous worker deployment. Do not market planned roles as running agents. Workers should read only scoped tenant inputs, write an immutable evidence artifact, record provider/model/usage metadata, and produce a draft or Needs You decision. Only the Release Steward can request a publication action, and the owner must approve the exact revision.

## AI provider layer

BusinessOS supports local Ollama and per-workspace Gemini, NVIDIA, OpenRouter and OpenAI API keys. Connections saves/removes each encrypted key separately and shows private, balanced, quality, economical and explicit OpenAI routing modes. A failed local call may fall back to one named cloud provider only if policy permits and that destination has *its own* key. The legacy generic `ai` key is treated as Gemini only. Chat and SEO proposals use the same tenant-bound route. No provider key is returned to the browser; cloud prompts can include relevant verified company context. [Customer-funded OpenAI API usage and gated ChatGPT plan sharing](../OPENAI_CUSTOMER_FUNDED_AI.md) are different paths.

Before provider-backed monitoring or scale: verify each live account/model contract, pin approved models, enforce spend/rate limits and prompt/data policies, add explicit provider failure states and key rotation receipts, and validate structured outputs against schemas. A normal text generation call is not a substitute for observing what ChatGPT Search, Google AI Mode or another product actually showed a buyer. [Gemini's generateContent REST contract](https://ai.google.dev/gemini-api/docs/generate-content/text-generation) and [OpenRouter's chat API](https://openrouter.ai/docs/api/api-reference/chat/send-chat-completion-request) are the provider references used for the existing adapters.

## Build order and release proof

1. Finish hosted identity, PostgreSQL runtime isolation, key/backup operations and a named staging website. These protect all SEO/AI evidence.
2. The tenant-scoped question watchlist records explicit engine, locale and session context. Next add cadence and evidence ingestion from approved providers; preserve raw source reference and unknowns.
3. Add competitor entities and comparable citation/mention reports only when matched sampling and licensing exist. Keep provider-estimated metrics separate from observed facts.
4. Add a content brief and UIBuilder request/receipt link for original research, service pages and local profile updates. Require claim, rights and owner review.
5. Complete a real audit → approved change → served verification → repeated outcome → lead/quote trace on one named site; then scale workers with retries, budgets, alerts and support runbooks.

Current verification: AI provider-isolation, vault revocation, auth/API ownership, SEO rule, website approval, visibility report and watchlist selftests pass locally. Browser save/use flow passed at mobile width. Live provider queries, automated AI search monitoring, competitor databases, scheduled reports and general production acceptance remain open.
