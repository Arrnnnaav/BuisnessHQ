# E2E implementation tasks

## Desktop private/local handoff (2026-11-26)

- [x] Package installer and single-file portable Windows artifacts with a hash manifest and `START_HERE.md`.
- [x] Verify the exact portable executable for first run, business profile, task, CRM installation, prospect, quote, restart, sign-in and persistence.
- [x] Audit all 19 app manifests, first-party agent/skill/connector packages, specialist agent teams and research sources; record real, preview, planned and hosted-only boundaries.
- [x] Keep experimental device sync disabled in the handoff build.
- [ ] Complete `docs/DESKTOP_ACCEPTANCE.md` on the actual recipient laptop for the exact portable hash.
- [ ] Record the recipient support contact and backup/recovery handoff.

Evidence: [desktop feature and agent audit](../docs/DESKTOP_FEATURE_AGENT_AUDIT.md) and [local laptop deployment guide](../docs/LOCAL_LAPTOP_DEPLOYMENT.md).

## Complete small-business operating system expansion (2026-11-26)

Approved scope: [capability map](../CAPABILITY_MAP.md). Completed module contract: [financial-core specification](../SPEC-financial-core.md). Next approval gate: [quote-to-cash specification](../SPEC-quote-to-cash.md).

### Financial core

- [x] Implement tenant-scoped ledger initialization, account creation, balanced idempotent posting, trial balance, restart and integrity verification.
  - Acceptance: integer-minor-unit entries post exactly once with ordered sequences; cross-tenant and corrupt/tampered state fail closed.
  - Verify: `node --test tests/ledger-store.test.mjs`.
  - Files: `core/accounting/ledger-integrity.mjs`, `core/accounting/ledger-store.mjs`, `tests/ledger-store.test.mjs`, `core/runtime/index.mjs`.
  - Evidence: implemented in `831fabd`; focused and foundation gates pass on 2026-11-26.
- [x] Add linked reversals, inactive-account enforcement and locked fiscal periods.
  - Acceptance: posted entries never mutate; one reversal is allowed; locked dates refuse new postings without state change.
  - Verify: focused ledger tests plus restart/tamper cases.
  - Evidence: 11 focused ledger cases and the full foundation gate pass on 2026-11-26.
- [x] Add authenticated, owner-scoped, paginated ledger APIs with boundary validation and audit events.
  - Acceptance: accounts, entries and trial balance are tenant-isolated; mutations have stable error/idempotency behavior.
  - Verify: focused real-server API test.
  - Evidence: `tests/ledger-api.test.mjs` covers authentication, tenant isolation, bounded queries, account lifecycle, posting, reversal, closure, integrity and mutation audit events.
- [x] Include ledger state in encrypted backup/restore and owner export, then add the Accounting workspace.
  - Acceptance: representative balances survive restart and restore; the UI exposes accounts, journals, trial balance and integrity state without editing posted history.
  - Verify: desktop/API tests, dashboard build and browser acceptance.
  - Evidence: encrypted restore preserves a representative balance and hash-chain integrity; owner export is scoped; the lazy-loaded responsive workspace covers setup, accounts, journals, reversals, trial balance, integrity and period closing. Automated browser inspection remains unavailable because this session has no Chrome DevTools connector.

### Dependent modules

- [x] Confirm the India billing contract in [SPEC-india-billing.md](../SPEC-india-billing.md), including GST modes, owner-entered tax applicability and no fabricated IRN/QR data.
- [x] Confirm the approved publishing contract in [SPEC-social-publishing.md](../SPEC-social-publishing.md), including exact approval and the hosted-media requirement for image publishing.
- [x] Confirm consent-based WhatsApp automation in [SPEC-whatsapp-automation.md](../SPEC-whatsapp-automation.md), including opt-in evidence, approved templates, quiet hours and delivery reconciliation.
- [x] Build India bill templates, exact GST calculations, immutable issuance, recorded sale journals, print and sales history.
  - Evidence: reusable template CRUD, GST/bill-of-supply/non-GST/reverse-charge modes, GSTIN/state checks, Indian financial-year numbering, ledger reconciliation, print/API/UI tests and owner export landed through `5613880`.
- [x] Build shared approved content/media calendar, scheduler and provider reconciliation.
  - Evidence: immutable revisions and media hashes, evidence-linked keywords, exact approval, per-destination claims, unknown outcomes, audit/export, local scheduler and UI landed in `46a97aa`, `4538cd9` and `65db135`.
- [x] Upgrade Google Business publishing and add Facebook, Instagram and LinkedIn adapters after provider access acceptance.
  - Evidence: current request adapters and mocked contract tests exist for GBP, Facebook, Instagram public-image containers and LinkedIn text in `8c51b3f`; real provider/app-review acceptance remains a release gate rather than an implementation checkbox.
- [x] Build WhatsApp consent, template sync, campaign/reminder scheduling, Cloud API send and webhook receipts.
  - Evidence: consent/opt-out, provider template sync, quiet hours/caps/kill switch, one-minute scheduling, Cloud API submission, signed webhook status handling, API/UI/export and restart tests landed in `6081ebc`; real Meta account acceptance remains open.

- [x] Approve [quote-to-cash specification](../SPEC-quote-to-cash.md).
  - Evidence: owner approved on 2026-11-26.
- [x] Build the receivables store and ledger reconciliation: configuration, invoice numbering, one quote/one invoice, partial payments, credit notes, aging, concurrency and crash recovery.
  - Evidence: 15 focused receivables cases pass on 2026-11-27, including restart, concurrency, idempotency, tenant isolation, tamper rejection, settlement reversal and interrupted-post reconciliation.
- [x] Add authenticated receivables APIs, mutation audit events, encrypted recovery/export and printable invoice projection.
  - Evidence: real-server acceptance covers authentication, cross-owner not-found behavior, conversion, settlement, credit, print, audit and owner export; receivables live under the encrypted data-root backup boundary.
- [x] Add the owner invoice/receivables workspace, accepted-quote conversion and idempotent overdue tasks.
  - Evidence: lazy-loaded responsive workspace, production dashboard build, deterministic monthly overdue task keys and concurrent task-store replay coverage pass on 2026-11-27.
- [ ] Build supplier expenses/payables, bank import/reconciliation and core financial statements.
  - [x] Payables store: suppliers, immutable bills, payments, reversals, aging and restart reconciliation (`SPEC-expenses-payables.md`).
  - [x] Payables authenticated API, audit/export and overdue tasks.
  - [x] Payables desktop UI plus focused, foundation, lint, build and desktop gates.
  - [x] Bank statement CSV import and owner-confirmed reconciliation (`SPEC-bank-reconciliation.md`).
    - Evidence: store and authenticated API suites pass inside `test:foundation` on 2026-12-13.
  - [x] Financial reports: general ledger, profit and loss, balance sheet and CSV export (`SPEC-financial-reports.md`).
    - Evidence: deterministic verified-ledger derivation, opening/period/closing natural balances, cumulative current earnings, imbalance disclosure, formula-safe CSV, authenticated owner isolation, no-mutation API acceptance and lazy-loaded report UI pass focused and full suites on 2026-11-27.
  - [x] Direct-method cash flow with owner-chosen cash accounts, reconciliation check and CSV.
  - [x] Monthly income vs expenses, month-end cash and receivable/payable aging charts.
  - [ ] Comparative periods and budgets remain follow-on report slices.
- [ ] Build POS checkout/refund/shifts, then inventory movements and cost of goods sold.
- [ ] Build quote-to-job, time/material/expense capture, profitability and recurring work.
- [ ] Build contracts/client portal, communications/calendar and reputation workflows through an optional hosted companion.
- [x] Build exact-content approved Facebook, Instagram, LinkedIn and Google Business publishing with scheduling and provider reconciliation.
  - Evidence: social revisions freeze exact evidence, copy, destination, CTA and media hash; text execution covers GBP/Facebook/LinkedIn, hosted immutable images cover GBP/Facebook/Instagram, and uncertain results stop for review. LinkedIn image upload and real-account provider acceptance remain explicit release limitations.
- [ ] Build roles, mobile/multi-device sync and consolidated business insights after transactional hosted storage is accepted.

### Checkpoint after each module

- [x] Financial-report focused behavior, failure, ownership and no-mutation tests pass.
- [x] Financial-report full `npm test`, `npm run test:desktop`, `npm run lint` and `npm run build` gates pass on 2026-11-27.
- [x] Refresh desktop package verification for the current private-handoff build.
  - Evidence: the clean current revision produced schema-3 hash-bound installer and portable artifacts; package verification, packaged-server smoke and isolated portable first-run/restart persistence passed on 27 November 2026. `dist-desktop/desktop-build.json` records the exact source commit and hashes.
- [ ] Complete independent recipient-laptop acceptance for the exact signed installer hash.

## 1. Atomic state snapshots
- [x] Add a shared JSON writer with unique temporary files, serialized same-process writes, flushed contents and error cleanup.
- [x] Route the foundation stores listed in the build progress report through it without changing file formats.
- [x] Preserve corrupt JSON in the JSON adapter and semantic index instead of silently overwriting it.
- [x] Verify overlapping saves, failed writes, reload and existing regressions.

## 2. Durable account-scoped sessions
Depends on 1.
- [x] Persist only session token hashes with expiry; existing user-only auth files load unchanged.
- [x] Login survives restart; logout and password change revoke durably.
- [x] Password changes affect only that account; overlapping registration cannot duplicate an email.
- [x] Validate identity/password types and lengths before password hashing.
- [x] Verify synthetic accounts, restart, expiry, duplicate registration and HTTP logout.
- [x] Add bounded local authentication attempt limits and Retry-After responses.
- [x] Add the Settings password change form and verify it on a 390px browser viewport.
- [x] Bind sandbox runs and workflow audit events to their owner; test two-owner API separation.
- [x] Refuse a missing/corrupt vault key when opening existing encrypted credentials.

Evidence: [2026-10-12 build progress](../docs/archive/BUILD_PROGRESS_2026-10-12.md). All 49 selftest suites, lint and dashboard build pass locally. Hosted identity remains open below.

## Delivered customer foundation
- [x] Serialize tenant profile/catalog/workbook/package/SEO mutations, commit only after persistence and reject corrupt/duplicate tenant records; concurrent/failure/restart regression suite.
- [x] Remove unused Vitest, replace watch mode with native Node tests, upgrade Vite/React plugin and refresh lockfile; zero full/production audit findings and clean reinstall/build/browser checks.
- [x] Task mutation persistence before memory commit, detached returned records, concurrent and failed-write regressions.
- [x] Encrypted stopped-writer runtime backup/restore, including key/artifacts and revoked restored sessions; adversarial path/encoding tests.
- [x] Seven onboarding packs with defaults, checklists and task templates; no external effects.
- [x] CRM contacts/leads, linked projects, exact approved quotations and recorded customer decisions; tests and mobile browser flow.
- [x] Serialized workflow decisions, pinned site approval inputs, durable execution claims and receipt reuse; concurrent provider-call regression.
- [x] Review 60 owner screenshots, sample three videos, inspect UIBuilder's 125-resource catalog/docs and primary repository/provider sources.
- [x] Owner-recorded search/AI observations with comparable contexts, preserved unknowns, tenant isolation, export/delete and mobile browser acceptance.
- [x] Apply PostgreSQL schema/migrations in an isolated local database; verify non-owner row policies, privileges, rollback and lock contention. Runtime PostgreSQL mode remains disabled pending adapter/request-boundary migration.
- [x] Refresh Home, sign-in and mobile shell with live tenant work and clear actions; verify a fresh profile has no assumed locale/currency and add response safety headers.
- [x] Isolate AI provider keys and fallback routes, add Connections key save/remove and mode controls, correct optional SEO/AEO/GEO guidance against current Google documentation, and summarize owner-recorded visibility by comparable seven-day windows.
- [x] Add tenant-scoped, durable buyer-question watchlist with save/use/remove UI, duplicate checks and restart/ownership tests.
- [x] Add a per-workspace OpenAI API key route and explicit owner-funded mode, with isolated key/revocation and mocked Responses API tests.
- [x] Restore the isolated API E2E demo to the current plugin stages, cover customer work and visibility, add it to Windows/Linux CI, narrow the generic AI-key endpoint, and add an owner-scoped core data download.

## 3. Website delivery and customer operations
Depends on the completed persistence/auth design.
- [ ] Complete the hosted identity/persistence work from `docs/SHIP_PLAN.md`.
- [ ] Complete concurrent approval/publication correctness and real staging publish/revert.
- [ ] Connect UIBuilder request/artifact tracking with existing approval gates.
- [ ] Deliver durable monitoring, notifications and first-party outcome reporting.
- [ ] Add licensed/provider-backed monitoring of saved questions with fixed sampling context, source receipts, spend limits and competitor comparisons; the current seven-day report uses owner-recorded samples only.
- [ ] Deliver subscription lifecycle, entitlements, cancellation/export and lead intake/booking.
- [ ] Capture provider, deployment, restore and browser acceptance for a named release.
- [ ] Obtain OpenAI commercial Sign in with ChatGPT access, then implement separate identity and plan-usage consent, token lifecycle, usage display and limit/revocation tests. See `docs/OPENAI_CUSTOMER_FUNDED_AI.md`.

Update this list with concrete completed evidence. General release remains blocked while these acceptance gates are open.

## 4. Feature-by-feature delivery (2026-10-18)

See `docs/archive/FEATURE_RESEARCH_BUILD_2026-10-18.md` for the ordered inventory, REA receipts, product gaps and limits.

- [x] Inventory current BusinessOS capabilities and launch gaps; select a vertical slice with comparable product and repository evidence.
- [x] Build owner-managed appointments within CRM with tenant-safe API, visible UI, exports and overlap checks.
- [x] Verify appointment unit/API/E2E behavior, lint and build; record results in `docs/archive/FEATURE_RESEARCH_BUILD_2026-10-18.md`.
- [x] Public owner-offered booking requests, bounded availability, consent, conflict prevention and per-peer rate controls; see the feature research log for hosted limits.
- [x] Run REA on the public booking page, complete a synthetic request and remove the desktop install prompt observed on that page.
- [x] Mark manually blocked owner-offered booking times as unavailable, with a cancellation regression.
- [x] Inspect Cal.diy's public booking backend source with REA; prevent historical closed/expired slots from exhausting the active offer limit.
- [x] Run REA on live Cal.com and Calendly demo forms, inspect public Cal.com client assets, and add optional company/phone qualification to BusinessOS booking with consent and API tests.
- [x] Inspect the live Cal.com booking page and public client assets with REA; group BusinessOS slots by visitor-local day, show timezone, and inspect day and form states at 390px.
- [x] Extend owner export with tenant-scoped Google Business post history and saved guide playbooks; verify API isolation and E2E export.
- [x] Add credential-free connected site metadata to the owner export and link the repository download path in Connections; test owner isolation and secret redaction.
- [x] Run REA on Activepieces trigger architecture and review Temporal/n8n schedule guidance; repair Meta scheduler UTC recurrence keys and current-week pickup, then test repeated, next-day and next-week ticks.
- [ ] Select hosted identity/database environment and migrate every authoritative store behind request-scoped transactions; verify RLS, upgrade/rollback and verified-email flows.
- [x] Implement and verify a standalone PostgreSQL task repository with transaction-local tenant context in an isolated database; keep runtime PostgreSQL mode disabled until every store is migrated.
- [ ] Complete artifact export, workspace deletion/provider revocation, backup retention and erasure receipts.
- [ ] Provider-backed calendar sync, reminders and outcome attribution after a named provider is selected.
