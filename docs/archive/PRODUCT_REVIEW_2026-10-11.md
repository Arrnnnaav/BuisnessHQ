# BusinessOS and UIBuilder product review

Reviewed: 2026-10-11. Target confirmed by the owner: a general product sold to many small businesses.

## Verdict

BusinessOS is a working local staging product with several useful vertical slices. It is not a verified general hosted release. UIBuilder is a working website development harness with quality gates; it is not a customer-facing website editor or an unattended website builder.

The most defensible first offer is: **keep a small business's website healthy, explain what needs improving, prepare changes grounded in its real business information, and ask the owner before publication.** Catalog and pricing recommendations can accompany that offer. Paid ads, a full CRM and messaging automation need further implementation and provider evidence.

This review includes source inspection, automated checks and focused repairs. Passing local tests does not establish real provider access, operational resilience, paying demand or legal readiness. Existing uncommitted work in both repositories was preserved. No customer connection, deployment, payment, DNS update or public publication was performed.

## What exists in BusinessOS

| Area | Current implementation and evidence | Remaining boundary |
|---|---|---|
| Dashboard | React/Vite pages for Home, Ask, Company Brain, profile, connections, apps, marketplace, approvals, tasks, activity, settings and Test Lab; production build passes | Full browser coverage, accessibility and performance acceptance across all pages are still needed |
| Identity | Owner registration/login, scrypt hashes, expiring in-memory bearer sessions, password change | Workspace membership and roles, verified email, recovery, brute-force controls, persistent session/revocation strategy and hosted threat review |
| Business knowledge | Provenance, confidence, verified facts, conflicts, semantic retrieval and tenant registries | Representative multi-industry ingestion, document/OCR coverage, correction UX and deletion/retention evidence |
| AI | Ollama generation, embeddings and optional encrypted cloud credentials; grounded chat and model routing | Per-tenant model policy in every agent, structured output validation, quality evaluation, usage/cost limits and provider outage behavior |
| Approvals | Durable JSON workflows with previews, evidence, idempotency and owner decisions; Git changes have separate PR and publication approvals | Concurrent decision safety, durable job execution, member authorization and hosted transaction semantics |
| Audit and secrets | Hash-chained audit and encrypted local vault | Central alert routing, log redaction review, key rotation, vault-key recovery and tested backup/restore |
| Catalog | Workbook grid, CSV/XLSX import/export, edits and merges | Representative customer workbook acceptance, large import limits, conflict/error UX and authoritative pricing facts |
| Pricing | Python staging bridge and recommendation history; no automatic price changes | Verify the real upstream engine with representative inputs, margin/rounding rules and business outcomes; bridge tests mock the runner |
| Website analysis | Public-site crawl with network protections, SEO/AEO/GEO findings and opportunities | Broader findings-to-fix coverage, ongoing monitoring, authoritative business context and outcome measurement |
| WordPress | Read/inspect and owned staging drafts; production publish remains hard denied | Live staging acceptance and provider-specific recovery tests |
| Git websites | Manifest-limited file changes, owned `bos/` branches, PR previews, pinned squash merge, verification and revert PRs | Real hosting/branch-rule exercise, stronger deployment receipts, review of concurrent edits and unsupported fix categories |
| Search Console | Read-only OAuth/client and SEO evidence loop | A centrally managed provider app and customer-friendly setup, token lifecycle and provider acceptance |
| Ads teams | Meta and OpenAI planning, copy/creative/report orchestration and scheduler scaffolding | Provider adapters, account scoping, verified measurement and guarded execution are incomplete. Preview writes are now disabled |
| Attribution | Lead/customer/revenue linking and ROAS logic | Real sales-source ingestion, duplicates/refunds/currency handling and verified revenue lineage; this is not a full CRM |
| Scheduler | Due-cycle logic, workflow/task surfacing and on-demand ticks | A durable worker, retry/backoff, locking, schedule/timezone corrections and notifications when the dashboard is closed |
| Guide / PointAI | Context help, internal element matching, redaction, setup playbooks and owner-scoped external sessions | Reviewed browser bridge and authenticated cross-origin privacy tests. The bookmarklet does not establish a working provider connection |
| Marketplace / operator | Readiness labels, installation lifecycle, signed declarative packages, review queue, rollouts, tenant plans and metadata-only analytics | Commercial subscription enforcement, remote distribution evidence, plugin sandbox review and operator access controls |
| Delivery | Local Docker Compose and installable PWA | Hosted deployment, TLS, upgrades, restore drills and incident operations; native desktop packaging is a separate roadmap item |
| Persistence | Original JSON services are used by the server/operator | PostgreSQL files exist but do not constitute a working migration. Runtime/preflight reject PostgreSQL mode |

Current plugin inventory: **19 total, 5 installable, 13 planned, 1 internal**. Installable apps are Catalog, SEO, Pricing, Meta Ads Team preview and OpenAI Ads preview. Planned manifests cover Analytics, Campaigns, Competitors, Content, CRM, Email, Google Business, Projects, Quotations, Reviews, Social, Website and WhatsApp. A manifest or a test-lab simulation is not a functioning integration.

Inspect `core/runtime/index.mjs`, `apps/server.mjs`, `core/data/tenant-store.mjs`, `core/auth/auth-service.mjs`, `core/runtime/workflow-engine.mjs`, `integrations/git-site/connector.mjs`, `plugins/seo/site-fix-service.mjs`, and `scripts/release-preflight.mjs` for the actual runtime boundaries.

## What exists in UIBuilder

Location: `D:/PROJECTS/UIBuilder`. Websites belong in separate repositories under `D:/UiBuildProj/<slug>`.

| Area | Implemented | Remaining work |
|---|---|---|
| Development harness | Agent definitions, stage packets, commands, handoffs and tool routing | Host execution is required; the harness does not launch unattended workers |
| Website starter | Next/React marketing starter, data-driven SEO, schemas/FAQs, contact/security/monitoring scaffolding | Customer configuration and per-site acceptance; starter data is deliberately placeholder content |
| Quality gates | G1, G2, G2.5, G3 and G3.5 with artifact evidence/owner approvals | A structural check does not substitute for owner approval or real deployment evidence |
| Designer Brain | Resources, rights/trust controls, patterns, routing and bounded learning | Real outcomes and rights reviews must continue; routing evaluations alone do not prove design quality |
| Growth contract | `seo.manifest.json`, route metadata, schemas, FAQs, crawler policy and `llms.txt` | Contract compatibility and live rendering must be checked together |
| Website maintenance handoff | `/connect` and an inspected BusinessOS connection plan | Real connection and approved PR/publish dogfood remain outstanding |
| ABizCreator site | Standalone review artifacts and a fresh independent scaffold | Current site STATE records pending G2/G2.5; the scaffold is not a launched finished site |

Fresh harness health: **56 checks pass**, including **122 resources, 22 patterns, 66 tools and 13 agents**. Counts are from this run, not the older milestone paragraphs in `plan/PROGRESS.md`. Review bootstrap reports no required missing items. The current site `docs/STATE.md` takes precedence over historical milestones when assessing that site's state.

## Findings fixed in this review

1. **Preview ads could write to providers.** Optimizer code used model confidence to decide whether to update bids/status directly. Full-cycle code could also fall through to media buying whenever a workflow was not awaiting approval, including a blocked workflow. Optimizers now return recommendations; campaign execution and provider HTTP mutation methods refuse writes. Campaign mutation API routes return a clear 409. Separate tests exercise model-labeled low-risk changes and blocked/completed workflow states.
2. **Ads used a mutable shared catalog.** Server handlers assigned each requesting tenant's catalog to a singleton service. An overlapping request could therefore change the business context used by another request. Each agent now reads the requesting tenant's own catalog, with a two-tenant regression.
3. **External guide sessions lacked consistent owner enforcement.** Start no longer trusts a body-supplied tenant id. Both API families enforce the authenticated owner for observe/advance/complete. A two-user HTTP regression checks each route.
4. **Guide matcher and completion wiring were broken.** The matcher received the wrong argument shape and its asynchronous result was serialized before completion. Completion also advanced only one step. These now use the actual matcher interface and idempotent completion; body-based client APIs match the server routes.
5. **PointAI's page could fail at runtime.** React style props were strings and the page advertised unsupported playbooks and a working cross-origin bookmarklet. It now uses the existing API client, backend playbooks and actual session progress, with loading/error/busy states and a clear browser-bridge boundary.
6. **Webhook handlers referenced `user` before initialization.** The routes now refuse with 503 until signature validation can route verified provider events to a tenant. This is not a working webhook implementation.
7. **Docker advertised PostgreSQL durability while storing JSON.** JSON is now explicit, PostgreSQL is an optional development profile, and unsupported runtime modes fail instead of silently misrepresenting storage. Database-only backups cannot protect the running application data.
8. **General-product branding still named ABizCreator.** The app shell, browser title and PWA names now identify BusinessOS. ABizCreator remains appropriate in explicit demo fixtures.
9. **Lint failed on an invisible BOM in a regex.** It now uses an explicit Unicode escape without changing the validation behavior.
10. **Release automation and handoff evidence were missing/inconsistent.** Added CI, synchronized the existing `pg` dependency into the lockfile, added the local site contract checker, and updated SEO readiness wording to include the Git publishing path.
11. **Primary navigation disappeared on phones.** Reused the existing navigation as a horizontal scrollable strip below 600px. Browser checks at 390px confirm the navigation remains available and the document has no horizontal overflow; the synthetic guide completed and Home navigation worked.
12. **Production dependencies had two moderate router advisories.** Upgraded `react-router-dom` to 7.18.4 and the supported Node minimum to 20. Clean lockfile installation, existing selftests, lint, build and focused browser checks pass. The production dependency audit now reports zero findings. Development tooling still reports eight findings and requires a separate reviewed upgrade.

## Validation recorded in this review

| Check | Result | Evidence boundary |
|---|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | Pass | Clean dependency install from the updated lockfile |
| `npm test` | All 36 selftest suites pass | Provider and pricing bridge tests include mocks; not live provider acceptance |
| `npm run lint` | Pass | Re-run after the final dashboard/mobile change |
| `npm run build` | Pass, 77 modules | Production dashboard bundle; not deployed hosting |
| `npm audit --omit=dev --json` | Zero vulnerabilities | Production dependency subset only |
| Full dependency audit | Eight findings: 2 moderate, 3 high, 3 critical | Dev tools/transitives include Vite/Vitest, tinypool, shell-quote, source-map-js, esbuild and brace-expansion; upgrades remain |
| Docker Compose configuration | Pass | Syntax/configuration only; no image build or recovery drill |
| Staging release preflight | Pass | 19 plugins, 5 installable, 13 planned, 1 internal |
| General production preflight | Blocked | Real deployment attestations/provider/operating evidence and production-ready plugins are missing |
| UIBuilder health | 56 checks pass | Harness structure/resources, not a completed customer site |
| Website contract checks | Both starter and ABizCreator blocked | Real URL/title compatibility fixes still needed |
| Focused Chromium browser check | Pass | Synthetic owner registration, guide start/progress/completion, desktop/390px navigation; zero console errors/warnings in checked flows |

Focused browser work used a separate temporary data directory and synthetic credentials. It did not connect a customer provider. Hosted CI, all dashboard route states, other browser engines, live billing, database isolation, provider publishing and backup restore remain unverified.

## Important work still unfinished

### General hosted release blockers

- Shared JSON persistence is not a transaction-safe hosted data layer. Several stores use direct file writes and process-local maps; a PostgreSQL adapter directory does not solve this. The experimental adapter `createStore` interface and the original service constructors are incompatible, and its `upsert` construction needs review.
- SQL RLS must use a non-owner application role with transaction-local tenant context; enabling policies alone does not prove isolation. No live PostgreSQL isolation/restore evidence was established here.
- Accounts currently map directly to owner ids. Team membership, roles, invitations, account recovery, per-workspace subscriptions and operator authorization are not a complete customer product.
- The auth endpoints need abuse controls and concurrency review. Existing bearer tokens in browser storage and in-memory sessions need an explicit hosted session design.
- `core/storage/backup.mjs` contains unfinished stream code, including a write stream passed as a pipeline input and a `/dev/null` placeholder. It was not run against customer data. Replace/test it before using it as a recovery procedure.
- Provider webhooks, tenant account ownership, token rotation and secret redaction need end-to-end review. Ads writes are safely unavailable, not ready to launch.
- Ads generation still has a shared model route and supplies a null API key; full support for each tenant's privacy/provider policy needs implementation.
- Scheduled growth work needs persistent workers and notifications; current on-demand scheduling cannot promise work while the application is offline.
- Commercial billing, checkout, subscription changes, entitlement enforcement, usage metering, cancellation, export/deletion and support processes are incomplete.
- Production infrastructure, uptime alerts, backup restore receipts, versioned upgrades and incident runbooks need a real named environment.

### OpenAI Ads adapter mismatch

2026-10-16 update: the account/campaign read client and connection UI now use the documented account-scoped Advertiser API key, `GET /ad_account`, and `GET /campaigns`. The old OAuth start/callback return 410. The remaining report and write methods are unavailable in the preview pending a real account and provider acceptance. The historical finding below explains why this correction was needed.

Official OpenAI documentation checked on 2026-10-11 specifies the Ads API base `https://api.ads.openai.com/v1`, per-account API-key bearer authentication and `GET /ad_account`. The existing adapter assumes `https://ads.openai.com/api/v1`, an advertiser-nested resource model and an OAuth flow. Its campaign update method uses PATCH while the official campaign reference specifies POST. Treat its mocked tests as planning tests, not provider compatibility evidence.

Sources: [authentication](https://developers.openai.com/ads/api-reference/authentication), [quickstart](https://developers.openai.com/ads/api-quickstart), [campaigns](https://developers.openai.com/ads/api-reference/campaigns). Rewrite against the documented contract and verify an authorized account before promoting this integration.

### Website contract mismatch

The new read-only checker was run against `UIBuilder/templates/marketing-starter` and `D:/UiBuildProj/abizcreator`. Both are **BLOCKED** for customer handoff:

- `site.url` remains `https://example.com`.
- `/contact` title is 19 characters and `/styleguide` title is 22; BusinessOS's payload validator requires 25–65.

This does not mean the template should have a invented live URL. Supply real customer configuration during the build and align the template's SEO data/rules with the maintenance contract. Existing unchanged short titles can also obstruct a route-file proposal because the validator checks the complete payload. No external site source or owner-reviewed artifacts were edited here.

## Product and sales recommendation

Sell one understandable recurring outcome: a healthier, better maintained website with an owner-controlled change history. Start with service businesses that already have a website and reliable business information. Treat business-specific industry packs as configuration/content after the shared workflow works.

The product experience should be: create workspace → describe business → connect site → first audit → see a prioritized issue with evidence → review a precise change → inspect preview → approve publish → see verification and subsequent outcomes. An empty workspace should lead to that flow rather than a marketplace full of unfinished apps.

Offer assisted onboarding and a bounded pilot before self-service subscriptions. Measure time to first verified audit, time to first approved change, recurring usage, support effort, successful deploys, reversions and renewal intent. Search impressions and enquiries are outcomes to measure; do not promise rankings, revenue or AI-answer visibility without evidence.

Pricing needs customer interviews and actual support/AI/hosting costs. A setup charge plus recurring maintenance is an experiment to validate, not an established price. The sales page, demo, support policy and cancellation/export flow must describe exactly which connected workflows work.

Implementation order, acceptance criteria and evidence requirements: [SHIP_PLAN.md](../SHIP_PLAN.md). Website ownership and future improvement routing: [UIBUILDER_INTEGRATION.md](../UIBUILDER_INTEGRATION.md). Current release evidence: [RELEASE_READINESS.md](../RELEASE_READINESS.md).

Market comparison and proposed differentiation: [COMPETITIVE_RESEARCH_2026-10-11.md](COMPETITIVE_RESEARCH_2026-10-11.md), covering 21 commercial products, 17 repositories and 58 missing/incomplete capabilities.
