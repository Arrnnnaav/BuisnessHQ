# Owner resource review and implementation choices

Target: one product for many small businesses. Reviewed 2026-10-12. This supplements [the competitive gap list](COMPETITIVE_RESEARCH_2026-10-11.md), rather than treating every screenshot as a product requirement.

## Coverage and provenance

- Visually inspected all 36 still images in `D:/PHOTO/new/seo aeo geo llmo` and all 24 in `D:/PHOTO/new/businessos agents`.
- Inspected sampled frames of the three SEO videos (42.9, 38.1 and 24.8 seconds). This is a visual review, not an audio transcription. Originals were untouched; extracted contact sheets are temporary review artifacts.
- Read UIBuilder's resource catalog (125 entries), resource library, screenshot triage, growth research integration and growth evidence playbook. Inspected its AEO/GEO rules and workflow instructions. Catalog approval describes UIBuilder's prior review; it does not install a resource or authorize customer data transfer.
- Opened [free-for-dev](https://github.com/ripienaar/free-for-dev). It is a discovery index for infrastructure services, not a guarantee of free commercial hosting or an application feature library.

## Screenshot ideas mapped to product gaps

| Input | Useful capability | Current state / build decision |
|---|---|---|
| SEO 7715–7718 | Audit → measured opportunity → approved fix → verification | Existing audit and Git/WordPress paths; strengthen effect claims and live acceptance. A successful technical audit is not measured AI visibility. |
| SEO 7740–7746, 7793–7795 | Content calendar, buyer prompt tracking, citation history, original research, weekly outcome reports | Build fixed question sets with engine/locale/time/source evidence, then repeatable reports. Preserve unknown measurements; screenshot traffic claims remain unverified. |
| SEO 7763–7770 | GA4, DataForSEO, Ahrefs, Trustindex, Screaming Frog, schema.org, Search Console, Clarity | Existing Search Console/crawl are the first sources. Other providers need scoped connectors and costs reviewed individually; no automatic installation. |
| SEO 7800–7803, 7809 | Reusable SEO and marketing checklists | Compare against existing rules; reference the repositories below. Do not add overlapping autonomous frameworks or claim heuristic scores are Google metrics. |
| SEO 7810–7816 | Original data, earned coverage, useful clusters, factual authority | Add briefs tied to verified Company Brain facts and evidence. Outreach requires exact recipient/content approval. No fabricated testimonials or automatic backlink exchanges. |
| SEO 7831 | Preferred Source button | Applicable to publisher discovery; follow [Google's publisher guidance](https://developers.google.com/search/docs/appearance/preferred-sources). Do not promise universal SMB ranking gains. |
| Agents 7350–7353 | Work orchestration, finance workflows, voice generation | Exact screenshot repository identities are partly unclear. Candidate primary repos are listed below; finance and voice need a concrete customer use case and separate acceptance. |
| Agents 7374 | Alibaba Accio sourcing/research | Supplier research pack candidate; do not infer verified suppliers or prices from promotional screenshots. |
| Agents 7505, 7533 | Agent goals, budgets, task history and approvals | Paperclip is a reference for durable execution and spend visibility. Extend existing runtime instead of replacing it with another manager. |
| Agents 7519, 7644 | Email validation and phone/channel gateway | Candidate adapters only. Delivery, caller identity and consent cannot be inferred from a successful SMTP probe or repository badge. |
| Agents 7624–7627 | Call coaching, enterprise knowledge, tender preparation, lead qualification → booking | Add source citations and permission-aware Company Brain retrieval first; lead intake, reminders and booking before voice automation. Tender/finance packs should produce reviewable drafts. |
| Agents 7729–7738 | Lead scoring, enrichment, buying signals, follow-up and lost-deal review | CRM now stores contacts/leads and projects. Next: recorded source/consent, explainable scores, due follow-ups, suppression and booking. Screenshot conversion percentages and inbox rotation claims are unverified; do not automate evasive bulk outreach. |
| Agents 7838 | Backlog → isolated implementation → reviewed PR | Reference SuperPlane's work orders and artifacts for UIBuilder handoffs, while retaining UIBuilder's actual gates. |
| SEO videos | Indexing, sitemap, canonicals, performance, business profiles and reviews | Add launch evidence checklists. Blanket advice about FAQ eligibility, banning AI content, one H1 or a two-second threshold is not a universal ranking rule. |

## Verified primary repositories

These are source references, not installed integrations. Licenses shown were visible on the primary repository during review; recheck the exact pinned revision and bundled assets before copying/distributing code.

| Repository | What it provides / proposed use | Decision |
|---|---|---|
| [Paperclip](https://github.com/paperclipai/paperclip) | Agent goals, budgets, governance and coordination; MIT | Compare execution/cost records with our runtime; avoid a second manager. |
| [geo-seo-claude](https://github.com/zubair-trabzada/geo-seo-claude) | GEO audits, crawler/schema checks and reports; MIT | Reference checklists; heuristic citability scores need calibration and explicit labels. |
| [claude-seo](https://github.com/AgriciDaniel/claude-seo) | Technical, local, ecommerce, international SEO and optional data extensions; MIT | Expand test fixtures and industry checklists as each rule gains evidence. |
| [marketingskills](https://github.com/coreyhaines31/marketingskills) | Marketing, copy, conversion and analytics skills; MIT | Brief/review checklists grounded in owner facts; sponsored tools are not automatically selected. |
| [firecrawl-workflows](https://github.com/firecrawl/firecrawl-workflows) | Crawl workflow examples | Reference import patterns; hosted API cost and per-example dependencies remain separate. |
| [check-if-email-exists](https://github.com/reacherhq/check-if-email-exists) | Rust email checks and HTTP backend; MIT | Optional validation adapter; unknown/catch-all results must not become guaranteed deliverability. |
| [Tel-Agent](https://github.com/Dpro-at/Tel-Agent) | Self-hosted phone assistant with channel connectivity; AGPL-3.0 | Defer bundled integration pending license/deployment review and a voice acceptance scenario. |
| [Symphony](https://github.com/openai/symphony) | Isolated autonomous implementation runs | Candidate identification for the unclear OpenAI screenshot; use bounded work/artifact ideas, not claimed screenshot identity. |
| [PersonaPlex](https://github.com/NVIDIA/personaplex) | Voice model code | Candidate for the NVIDIA screenshot. Model-weight terms and hardware costs need separate review. |
| [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) | Streaming speech, voice design and cloning | Candidate for the Qwen screenshot; defer until voice workflow, speaker consent and operating cost are specified. |
| [SuperPlane](https://github.com/superplanehq/superplane) | Work orders, automation stages, durable runs and reviewable PRs | Useful UIBuilder receipt model; repository describes an Apache-2.0 engine, review enterprise-directory terms separately before reuse. |

[Hawk Academy's SEO skills page](https://hawkacademy.co/claude-seo-skills) was accessible as an editorial reference. The Ahrefs Omnia and guessed Distrbb website addresses could not be verified; no free-tier or results claims were accepted from those screenshots. Readable screenshots do not grant permission to run their installation commands.

## Infrastructure shortlist from free-for-dev and UIBuilder

| Service | Current primary-source finding | Fit and limitation |
|---|---|---|
| [Supabase](https://supabase.com/pricing) | Free: 500 MB database, 1 GB files, 50,000 monthly active users; projects pause after a week of inactivity | Candidate for hosted PostgreSQL/auth; requires actual migrations, policies, recovery and a paid reliability plan. Current JSON stores do not become hosted-safe by adding a URL. |
| [Resend](https://resend.com/pricing) | Free transactional allowance: 3,000 emails/month, 100/day | Candidate for verified-email/recovery and approved notifications; quotas and verified sending domain matter. |
| [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) | Standard free allowance includes 10 GB-month storage and bounded operation counts | Candidate for encrypted offsite backups/artifacts; operation overages can cost money, restore and retention still need implementation. |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | Limited to personal, non-commercial use | Do not use Hobby as the commercial-product hosting plan. Review a commercial plan or another host. |

No accounts, billing, deployment or third-party data transfers were created. Free tiers are useful for development; none establishes production readiness.

## UIBuilder connection and differentiation

BusinessOS should own customer identity, verified facts, lead/quote records, change approval and outcome history. UIBuilder should receive an immutable brief with project/site ID, approved facts, requested pages, constraints, acceptance checks and resource provenance. Return a receipt with source revision, artifact hashes, preview URL, gate evidence and test results. Publishing remains a separate approval for the exact returned revision. No gate approval may be inferred from a finished build.

Use UIBuilder's resource metadata and `growth-evidence.md` as versioned inputs. Do not share an absolute local path as a hosted integration, execute catalog commands blindly, or copy resources marked inspiration-only. The catalog explicitly records a Lightswind restriction on public builders/generators; keep that exclusion until the primary license is reviewed for the exact proposed use.

The strongest product position is a traceable loop: customer question → verified business fact → approved site change → observed citation/search result → qualified lead → approved quote → recorded customer outcome. This makes the product useful even when a model cannot safely take an action. It requires measurable receipts and reliable operations; the idea alone is not proof of competitive advantage.

Build order: hosted identity/storage and recovery; exact website delivery/UIBuilder receipts; question observations and recurring outcomes; lead intake/follow-ups/booking; subscriptions and usage enforcement; then optional voice, tender, procurement and finance draft packs. Existing technical SEO features and seven onboarding packs are foundations, not substitutes for these missing acceptance gates.
