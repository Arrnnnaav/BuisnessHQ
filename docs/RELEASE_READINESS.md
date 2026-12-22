# BusinessOS release readiness

**Desktop-first update (2026-10-18):** The Windows desktop app is the intended initial product. Use [desktop release plan](DESKTOP_RELEASE_PLAN.md) for distribution gates. Hosted PostgreSQL, a public host and a subscription processor are not intrinsic to a single-machine desktop release, but public booking, website intake and inbound provider webhooks cannot be offered from the loopback-only app. The desktop installer rebuilt with the current dashboard and its packaged-server smoke test passed; `Get-AuthenticodeSignature` still reports `NotSigned`. The hosted `release:production` command below is not a desktop release approval.

Last local implementation verification: 2026-10-17. Production infrastructure and real provider deployments remain unverified.

Current inventory and remaining work: [product review](archive/PRODUCT_REVIEW_2026-10-11.md), [general-product delivery plan](SHIP_PLAN.md), [UIBuilder integration](UIBUILDER_INTEGRATION.md).

The [launch risk register](archive/LAUNCH_RISKS_2026-10-17.md) ranks the remaining general-release blockers, lists acceptance evidence and records the desktop local-request guard and new GitHub verification workflow from the latest audit.

## Decision

The repository is ready for local staging and a tightly controlled, read-only/recommendation-only customer pilot after the operational pilot gate passes. It is not ready for an unrestricted production launch or autonomous writes to customer systems.

The launch UI now has a live Home work surface, labelled sign-in, responsive navigation and linked work counts. Fresh JSON tenants start without an assumed country, currency or time zone; priced imports need an explicit currency. Basic HTTP safety headers are present. This is a product/UI improvement, not evidence of hosted deployment, billing, provider or production-plugin acceptance. The latest `release:production` run is blocked.

The Windows desktop shell now starts the existing dashboard and API on a random loopback port, stores data under the current Windows user profile, blocks browser permissions, and stops the local server on exit. Home now leads with approvals and tasks, with business health and activity in a right rail. Packaged server start/stop/reopen and the full local test suite pass. The installer is unsigned, and a complete installed-GUI/customer-machine acceptance pass remains open. See [desktop setup](../apps/desktop/README.md).

SEO/AI follow-up: Connections now saves and removes per-provider Gemini, NVIDIA and OpenRouter keys; local fallback cannot send one provider's key to another. The SEO audit labels optional `llms.txt`/FAQ suggestions as informational and stops treating old, truthful sitemap dates as defects. Owner-recorded visibility has a durable buyer-question watchlist and seven-day sample report. These are local code/test results, not live provider-backed AI visibility monitoring. See [SEO/AI growth plan](archive/SEO_AI_GROWTH_PLAN_2026-10-12.md).

Customer-funded AI follow-up: OpenAI API-key routing is implemented per tenant with an explicit mode and encrypted key revocation. This uses the customer's separately funded API account; live provider/billing acceptance remains open. Account-based ChatGPT plan and credit sharing is a separate, currently unapproved commercial integration. See [OpenAI customer-funded AI](OPENAI_CUSTOMER_FUNDED_AI.md).

Core workspace JSON download now covers owner-scoped business records, work, SEO evidence and approvals while omitting credentials and sessions. It does not yet cover website files, derived indexes, operator data or a verified deletion/cancellation workflow, so full portability remains open.

Run the gates from the repository root:

```powershell
npm run release:check
npm test
npm run lint
npm run build
```

The real-customer pilot gate additionally requires explicit operational attestations. These variables are confirmations, not credentials; secrets remain in the encrypted tenant vault or deployment secret manager.

```powershell
$env:CUSTOMER_PILOT_APPROVED="1"
$env:OPERATOR_TOKEN="replace-with-a-unique-random-token-at-least-32-characters"
$env:BUSINESSOS_AI_CONFIGURED="1"
$env:BUSINESSOS_TLS_TERMINATED="1"
$env:BUSINESSOS_BACKUP_CONFIGURED="1"
$env:BUSINESSOS_EXTERNAL_WRITES="0"
npm run release:pilot
```

Never set an attestation until it has actually been verified for the named customer deployment.

## Plugin inventory

| Plugin | Stage | Customer install | Current quality boundary |
|---|---|---:|---|
| Catalog | Pilot | Yes | Workbook grid, multi-file CSV/XLSX import, XLSX export, dynamic rows/columns, cell editing and merges are implemented and tested. |
| SEO | Pilot | Yes | Public crawl, Search Console evidence, grounded proposals and WordPress staging drafts. Git sites also have manifest-limited PRs, previews, separate pinned publishing approval, verification and revert PRs; provider/deploy acceptance remains outstanding. |
| Pricing | Pilot | Yes | Catalog validation, isolated Python staging run, recommendation history and dashboard workspace are implemented. It never applies prices. |
| AI Meta Ads Team | Preview | Yes | Planning/reporting orchestration and read adapter code exist. Service, provider client and campaign API writes are disabled until a reviewed execution adapter ships. |
| OpenAI Ads | Preview | Yes | A separate account-scoped Advertiser API key can be verified and encrypted; the read-only account/campaign list uses documented endpoints. Reports, team runs and provider writes are disabled until live account acceptance. |
| Pricing Agent | Internal | No | Tested Python adapter used by Pricing; intentionally not a separate customer app. |
| Analytics | Planned | No | Manifest only. |
| Campaigns | Planned | No | Manifest only. |
| Competitors | Planned | No | Manifest only. |
| Content | Planned | No | Manifest only. |
| CRM | Pilot | Yes | Owned contacts/leads, website intake, follow-up tasks, optional Resend acknowledgment, signed email and WhatsApp text inboxes, editable AI email drafts and one confirmed reply attempt per message. No live site or provider handoff verified. |
| Email | Planned | No | Full email app remains a manifest. CRM has a narrow Resend inbox and reply path, not a campaign service. |
| Google Business | Pilot | Yes | Owner OAuth connection, weekly factual posts and owner-confirmed public review replies for a verified location. Live provider acceptance remains outstanding. |
| Projects | Pilot | Yes | Manual owned projects, statuses and due dates linked to contacts. No collaboration or scheduling automation. |
| Quotations | Pilot | Yes | Draft line items, currency minor units, frozen owner approval and owner-recorded customer decision. No tax, delivery, signature or payments. |
| Reviews | Planned | No | Manifest only. |
| Social | Planned | No | Manifest only. |
| Website | Planned | No | Manifest only. |
| WhatsApp | Planned | No | Full standalone app remains a manifest. CRM has a narrow owner-connected Cloud API text inbox and reviewed replies inside the customer service window. |

All 19 entries remain visible in the marketplace. Planned/internal entries are server-blocked from customer installation; this cannot be bypassed by changing the button in the browser.

## Agent, skill, and connector inventory

Eight signed first-party package definitions are seeded:

- Agents: `email-operations`, `seo-growth`, `meta-ads-team`.
- Skills: `email-curation`, `seo-opportunity-review`, `meta-ads-strategy`, `meta-ads-safety`.
- MCP contract: `email-connector` with explicit `email.send` approval.

The Meta Ads Team contains seven specialist employees—Strategist, Copywriter, Creative, Media Buyer, Optimizer, Analyst, and Account Manager—under one orchestrator. The marketplace package called `meta-ads-team` represents that whole coordinated team, which is why the package inventory reports three top-level agents rather than nine.

## PointAI

Implemented:

- In-product chat, contextual suggestions, UI element matching and highlight instructions.
- Setup playbooks for Search Console, WordPress staging, and email.
- External guide sessions restricted to approved HTTPS hosts.
- Observation sanitization that accepts labels/roles/URLs but rejects values and sensitive fields.
- No storage or telemetry path for page contents, credentials, customer conversations, or form values.

Current boundary: PointAI can guide a user using sanitized page metadata, but the repository does not yet ship a reviewed browser extension or controlled browser driver that opens and operates arbitrary third-party pages. It must not be described as autonomous external-browser control.

## Operator console

```powershell
$env:OPERATOR_TOKEN="replace-with-a-unique-random-token-at-least-32-characters"
npm run operator
```

Open `http://127.0.0.1:4180`. The token is a local operator password; 32 characters provides enough entropy to resist guessing. Use a password manager or secret generator, never commit it, and use a different value per environment.

The console includes tenant/user assignment, install/health analytics, recommendations, review queue, signed immutable registry releases, channel/rollout management, kill switches, first-party package status, and the GitHub Plugin Studio pipeline. Its token is retained only for the browser tab through `sessionStorage`.

## What blocks general production

- No hardened hosted deployment, TLS/reverse-proxy configuration, alert routing, offsite retention policy or named deployment disaster-recovery exercise is verified. Synthetic encrypted runtime backup/restore is tested; see [backup instructions](RUNTIME_BACKUP.md).
- Owner export includes GBP post history and saved guide playbooks alongside core business records. Website files/artifacts and full erasure across stores, providers and backups still need an implemented procedure and acceptance receipts.
- AI needs a verified local Ollama endpoint or encrypted tenant provider credential.
- PointAI external browser control needs a reviewed extension/driver and adversarial privacy testing.
- Meta OAuth/read and ads-team code exists, but real provider acceptance, signed webhook tenant routing and verified sales-source ingestion remain incomplete. Its requested preview permissions are now read-scoped and account lookups keep tokens out of URLs. Preview writes are disabled. OpenAI Ads account/campaign reads now follow the documented API-key contract, but reports, live provider acceptance and writes remain open.
- The full Email, WhatsApp, content, campaigns, reviews, social, website, competitors and analytics apps remain roadmap manifests. CRM has manual pilot workspaces, Harvey CSV contact import, website intake, narrow Resend and WhatsApp text inbox/reply paths; the Google Business app can publish owner-reviewed replies to connected location reviews. No live email or Meta messaging provider, Google review reply or website form has been accepted in a pilot; campaigns and ongoing automated conversations remain unimplemented.
- No plugin is labeled production yet; `npm run release:production` deliberately remains blocked.
- Runtime PostgreSQL mode, cross-process tenant isolation, verified email and provider-backed recovery, subscription entitlements and payment lifecycle are still absent. Saved one-use recovery codes now work locally when an owner has generated and stored one in advance. JSON mode is limited to one server process for a controlled pilot. A named website staging/publish/revert flow and payment provider have not been supplied or accepted.
- Current full and production-only npm dependency audits report zero vulnerabilities after removing unused Vitest, upgrading Vite/React tooling and refreshing transitive versions. Node 24 is required. Deprecation/support review and actual CI execution remain separate release work.

Latest local evidence (2026-10-15): 49 selftest suites and two Node runtime tests, lint, dashboard production build, isolated API E2E demo, staging preflight, and production-only npm dependency audit pass. The demo exercises customer work, quote approval, a saved buyer question, owner-recorded visibility and core export; AI generation is skipped unless `BUSINESSOS_E2E_REQUIRE_AI=1` is set and a real provider is available. Synthetic Chromium checks cover registration, OpenAI key save/remove without a provider call, a 390px viewport and a downloaded owner-scoped export without the synthetic key. `release:production` remains blocked on real operational/provider evidence. The UIBuilder `abizcreator` local site contract is blocked on its placeholder URL and two short titles; its production gates and named deployment remain pending. An additional opt-in PostgreSQL 18 test previously passed migration and restricted-role isolation against two synthetic tenants; runtime PostgreSQL support is still disabled. These local checks do not substitute for provider, deployment, billing or restore acceptance. See [build progress](archive/BUILD_PROGRESS_2026-10-12.md), [product review](archive/PRODUCT_REVIEW_2026-10-11.md) and [competitive research](archive/COMPETITIVE_RESEARCH_2026-10-11.md).

2026-10-16 follow-up: full `npm test`, lint, dashboard build, isolated API E2E demo and staging release preflight pass after the SEO accuracy, Harvey CSV import and read-only OpenAI Ads changes. The E2E demo skips live AI generation. The production preflight remains blocked by customer consent, operator token, tested AI provider, TLS, customer-root restore and the absence of a production-stage plugin. Live OpenAI Ads and Meta provider acceptance is still pending. A fresh browser check could not run because automatic approval review rejected the local background server launch; previous Chromium evidence above is from 2026-10-15.

2026-10-16 CRM reply follow-up: full `npm test`, lint, dashboard build, isolated API E2E demo, staging preflight and production-dependency audit pass. API tests start a real local server and exercise signed Resend and WhatsApp webhook verification, WhatsApp inbox deduplication and tenant isolation; provider send tests use local fakes. No live Resend, Meta WhatsApp or Google Business account was available for provider acceptance or deliverability checks. The demo skips live AI generation and does not exercise a deployed website form.

2026-10-16 website handoff follow-up: the UIBuilder marketing starter has an optional server-side CRM intake route with stable submission IDs. The local ABizCreator SEO contract passes with its real canonical domain. A reproducible Docker image builds from the lockfile and responds to `/api/health` on loopback. No remote, named staging URL, host or G3/G3.5 release receipt exists for ABizCreator, so provider-backed form delivery and the site publish/revert flow remain unaccepted. See [staging setup](STAGING_SETUP.md).

2026-10-16 ABizCreator connection update: the independent site now also has the optional server-side CRM form handoff with no automated reply consent. Local tests cover accepted and rejected responses; there is still no remote delivery receipt. G3/G3.5, a named HTTPS staging target and provider acceptance remain pending.

Local verification after this handoff: full BusinessOS `npm test`, lint, dashboard build and staging preflight pass; UIBuilder starter unit tests (16), typecheck, targeted ESLint and production build pass. The auth API test now allows a ready shared local Ollama route while still proving that one owner's Gemini key is unavailable to another owner. These checks use local or synthetic services and do not prove general production readiness.

## Customer pilot scope

2026-10-17 dashboard update: Home now uses tenant CRM leads, owned tasks and the approval queue for a dated seven-day comparison, daily leads chart, recorded lead-source breakdown and overdue follow-ups. The [UI review](ui/INSIGHTS_UI_REVIEW.md) includes desktop and phone screenshots plus official-product research. Full `npm test`, lint and dashboard build pass; a fresh isolated Chromium session showed one synthetic lead in the chart with no browser errors or 390px overflow. The Windows installer was rebuilt with this UI. Its Authenticode status is `NotSigned`; live provider, deployment and billing acceptance remain open.

The runtime uses JSON persistence with atomic replacement for foundation state snapshots and single-process mutation serialization in auth, tenant data, workflows, tasks, customer work and visibility; PostgreSQL mode is rejected until the migration is complete. This does not establish cross-process or cross-file transactions. The PostgreSQL backup utility does not protect the running JSON/vault state; the separate encrypted [runtime backup](RUNTIME_BACKUP.md) does when all writers are stopped and the complete authoritative data root is selected.

Use a new isolated tenant and synthetic/non-sensitive seed data first. Enable Catalog, Pricing, and read-only SEO. Meta Ads may be shown only as a planning preview. Keep external writes off. Obtain written customer consent, define support/rollback contacts, verify backup restore, then run the authenticated end-to-end demo before onboarding real data.

2026-10-18 CRM booking update: Owners can record appointments and offer public request slots from CRM. The shareable BusinessOS booking page creates a lead and planned appointment atomically, with fixed consent receipt, idempotent retry, overlap checks and per-peer rate limits. Full `npm test`, lint, dashboard build and isolated E2E demo passed; the public API/HTML route was covered by tests. A synthetic Chromium REA replay completed the public request flow. It found a desktop install prompt on the customer page; the prompt was suppressed there, and a second REA capture confirmed it was gone. A public HTTPS host, trusted proxy/shared limiter, external calendar checks, email verification/invitations and live visitor acceptance remain release gates. Research and implementation evidence: [feature research build log](archive/FEATURE_RESEARCH_BUILD_2026-10-18.md).
