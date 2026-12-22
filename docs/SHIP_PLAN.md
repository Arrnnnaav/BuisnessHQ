# General-product delivery plan

Date: 2026-10-11. Target: sell BusinessOS to many small businesses. This is the remaining delivery backlog, not a claim that these features were built.

Market-informed priorities and integration candidates: [competitive research](archive/COMPETITIVE_RESEARCH_2026-10-11.md). Its 58-gap inventory informs this backlog; it does not expand the first release to all competitor features. First complete reliable website maintenance, then lead intake/booking and fact consistency across supported destinations.

## Release scope

First version: workspace onboarding, verified company facts, website connection, SEO/AEO/GEO audit, prioritized proposals, exact approvals, preview, controlled publication, verification, rollback history, catalog and pricing recommendations. Existing ads apps remain clearly labeled planning previews. Release additional integrations when their own acceptance evidence exists.

2026-10-18 direction: the initial product is the Windows desktop app. Use the [desktop release plan](DESKTOP_RELEASE_PLAN.md) for its release gates. The hosted work below remains the path for a future shared service and inbound customer features; it is not a prerequisite for a single-machine, local-first desktop release. A desktop window does not make its loopback server reachable from a customer's website or booking browser.

## Completed in the 2026-10-11 review

- [x] Review BusinessOS and UIBuilder source/status/ownership boundaries.
- [x] Disable preview ads writes at service, client and campaign API boundaries.
- [x] Remove the shared tenant catalog from ads generation.
- [x] Enforce external guide session ownership and fix matcher/advance/complete wiring.
- [x] Repair PointAI's React page and render only supported guides and real progress.
- [x] Refuse incomplete webhook routing explicitly.
- [x] Make JSON runtime storage explicit; reject unsupported storage modes.
- [x] Remove customer-specific branding from the general application shell/PWA.
- [x] Add a read-only website contract check and regressions.
- [x] Add Windows/Linux CI release checks; hosted CI execution still requires a push.
- [x] Document inventory, release blockers and future website change routing.
- [x] Restore existing primary navigation on phones with a scrollable navigation strip; verify guide completion and navigation at 390px.
- [x] Upgrade the router dependency to resolve the production dependency audit findings; clean lockfile install, lint and build pass.
- [x] Research competitors and repositories, record feature gaps, integration constraints and differentiated offer hypotheses.

## P0 — data and identity before hosted customers

2026-10-12 increment: atomic foundation JSON snapshots, persistent hashed sessions, durable logout/password revocation, bounded local auth attempts, Settings password change, sandbox/audit owner filtering and vault-key recovery guards are implemented and locally tested. See [build progress](archive/BUILD_PROGRESS_2026-10-12.md). These complete portions of the rows below; none of the hosted P0 acceptance rows is fully closed.

| Work item | Existing code to extend | Done when |
|---|---|---|
| Complete persistence migration | `core/storage`, original runtime stores and both servers | All services use a common working persistence boundary; tests pass with real PostgreSQL and JSON; migrations are repeatable; no silent data loss |
| Transaction-safe approvals and writes | `WorkflowEngine`, `SiteFixService`, tenant store | Concurrent approvals/publishes cannot create duplicate effects; retries preserve the exact approved payload and execute once |
| Tenant isolation | storage adapters, auth, operator, integrations | Two tenants cannot read/change each other's data, sessions, packages, jobs, provider accounts or secrets; a real non-owner DB role passes isolation tests |
| Hosted identity | `AuthService`, SignIn, session/API client | Verified identities, recoverable access, persistent, revocable sessions, brute-force and registration abuse controls, logout/password-change invalidation and invitations/roles work |
| Backup and recovery | data stores, vault, backup utility | Encrypted backup includes authoritative data, artifacts and required keys; restore into a clean environment succeeds; corrupt/missing keys fail clearly |
| Upgrade/migration safety | package manifests, Docker, schema migrations | A known release upgrades and rolls back with preserved customer data and documented restore requirements |
| Secret/data review | vault, provider clients, audit/telemetry | No token/customer text leaks in error responses or operator telemetry; rotation, revocation and deletion are exercised |

These items cannot be replaced by setting environment attestations or changing a plugin stage to production.

## P1 — a customer can reach the core outcome

| Work item | Existing code to extend | Done when |
|---|---|---|
| Generic onboarding | profile, connections, Home and Guide | A new business sets name, locale, currency, site and goals without demo assumptions; refresh/retry resumes setup |
| Connection UX | website connection and provider adapters | Owners connect a client-owned site/account without creating developer apps; token expiry and permission failures have a recoverable path |
| Provider-wide Git access | Git connector and vault | A reviewed GitHub App or equally scoped installation handles per-site permissions and rotation; manual PAT remains an assisted-pilot option |
| First audit and priorities | website auditor, opportunity engine, SEO workspace | Every issue has evidence, affected route, priority, expected change and an honest support status; unsupported fixes route to UIBuilder |
| Real PR/publish acceptance | Git connector, site-fix service, CI/host | One named staging site completes PR → preview at approved SHA → separate publication → verified served change → approved revert; branch protections and failed deploys are exercised |
| Payload/contract alignment | site checker, validators, UIBuilder template | Customer configuration removes placeholders, all SEO routes validate, and edited data actually changes HTML/sitemap/robots/FAQ/schema |
| AI trust and policy | model router and agent services | Every agent obeys tenant privacy/provider settings, validates structured outputs and business claims, handles outages, and records grounded evidence and usage |
| Browser and accessibility | dashboard/pages | Key flows work with keyboard, narrow screens and screen-reader semantics; all routes handle loading, empty, denied and error states; no runtime errors |
| Resume/reject workflow UX | Needs You and experiment lifecycle | A rejected publish can be revised/re-reviewed, stale approvals cannot execute, deploy delay is visible, and rollback status matches live reality |

## P2 — customers can buy, retain and leave

| Work item | Existing code to extend | Done when |
|---|---|---|
| Commercial plans | operator tenant plans/entitlements | A small set of plans maps to real features/usage; client UI cannot bypass server entitlements |
| Billing | new provider adapter through existing event/workflow boundaries | Checkout and verified webhook events handle duplicate/out-of-order events, renewals, failure/grace states, upgrades and cancellation; no raw payment details are stored |
| Usage and spend | AI runtime, audit and operator metadata | Per-workspace quotas/costs have deterministic counters and limits; no hidden paid provider fallback |
| Durable recurring work | scheduler, task store, event bus | Jobs run when no dashboard is open; locking, retry/backoff, dead-letter handling and timezone/cadence behavior pass |
| Owner notifications | approvals/tasks and reviewed mail adapter | Useful digest/action notices arrive without duplicates, include no secrets, and follow opt-out preferences |
| Outcomes | SEO experiments, attribution | Before/after measurements use comparable windows and verified sources; reports distinguish missing data from zero and avoid causal claims without evidence |
| Support operations | operator and docs | Support can inspect permitted metadata, recover failed workflows, export diagnostics safely and follow an incident escalation/rollback runbook |
| Data portability | tenant/brain/catalog/artifact stores | Core owner-scoped JSON download is implemented; finish artifact export, credential revocation, deletion/retention and cancellation so every copy is handled |
| Product site and sales assets | UIBuilder product-site pipeline | Honest live demo, offer, scope, pricing experiment, support/cancellation information and original proof are approved through normal design/launch gates |

Payment-provider credentials, domain selection, customer consent and legal/commercial terms require real owner input. Their absence should leave integrations unconfigured rather than simulated as production-ready.

## P3 — expand only after the first offer works

1. Lead inbox and simple pipeline, using existing attribution ids with explicit customer ownership. Add quotations linked to catalog prices and owner-approved margins. A CRM manifest is not a delivery.
2. Google Business profile/read metrics, then drafted posts/review replies; publication needs provider access, permission checks and owner approval.
3. Email/WhatsApp follow-up with consent, templates, delivery receipts and opt-outs; unsolicited messaging is not a launch shortcut.
4. Content/project repurposing from rights-cleared customer assets, with claim/provenance checks and preview review.
5. Analytics/Search Console/GA4 reporting with a unified evidence model and verified lead/revenue sources.
6. Reviewed Meta and OpenAI Ads read adapters, then campaign execution only after account scoping, spending guards, exact approvals and provider tests exist. Correct the OpenAI Ads API contract first.
7. PointAI browser bridge only when onboarding evidence shows it earns its maintenance/privacy cost. Keep human action for credentials and submission.
8. Multi-industry packs, native packaging, broad marketplace execution and autonomous routines after retention and operating evidence justify them.

## Acceptance evidence before a general launch

- [ ] Named release commit and reviewed diff, including the pre-existing uncommitted work.
- [ ] Clean install from the lockfile on supported systems; tests, lint and production build pass in CI.
- [ ] Dependency/security scan triaged; no unresolved release-blocking vulnerability; intentional exceptions have evidence and review.
- [ ] Browser acceptance across desktop/mobile, keyboard and major supported engines.
- [ ] Multi-tenant authorization and concurrency tests against the actual hosted persistence layer.
- [ ] Verified provider connections, scoped credentials, rotation, revoked access and outage behavior.
- [ ] Actual staging website deploy/revert receipts linked to approved commit/artifact hashes.
- [ ] TLS, health checks, alerts, encrypted backup and clean-environment restore receipts.
- [ ] Quotas, billing sandbox lifecycle and cancellations tested without real charges.
- [ ] Support, privacy/retention, export/deletion and incident procedures ready.
- [ ] Several consented customer trials demonstrate the same core workflow and renewal intent; the number/targets are chosen before the trials.
- [ ] Release stage promoted only after those checks, and production preflight passes with truthful deployment attestations.

Do not broaden the first release to every roadmap plugin to make the feature list look complete. The recurring website workflow and reliable customer operations are the release criteria.
