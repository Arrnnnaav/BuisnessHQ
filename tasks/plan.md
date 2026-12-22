# E2E product build

Started 2026-10-12, authorized by the owner to apply the release work and begin building an E2E shippable product. Product scope and acceptance gates remain in `docs/SHIP_PLAN.md`; competitor gaps inform priorities, not a commitment to build every competitor feature.

Build order: data durability → protected recoverable identity → transaction-safe website approvals → connected UIBuilder improvements → recurring monitoring/results → billing and lead intake. Preserve pre-existing work. Do not promote production readiness based only on mocks or environment attestations.

Delivered so far: runtime/account hardening, encrypted stopped-writer backup/restore, seven onboarding packs, manual CRM/projects/quotations, durable Git execution claims and an owner-recorded visibility log. See `tasks/todo.md` and the build progress report for evidence. Next: hosted identity/storage, UIBuilder artifact lifecycle, durable recurring work, lead intake/booking and commercial acceptance. Atomic file replacement and local queues do not establish cross-process transactions; incomplete PostgreSQL adapters remain disabled.

Verification uses isolated temporary data and synthetic owners. Live customer data, publication, payments and deployment acceptance require named configured environments.

## Desktop private-handoff completion (2026-11-26)

The immediate release target is now a dependable, private/local Windows handoff, not the full hosted SaaS backlog below. The feature and agent source of truth for this milestone is `docs/DESKTOP_FEATURE_AGENT_AUDIT.md`.

Ordered work: verify the exact portable artifact across the core owner journey; inventory every app, agent and research source with honest readiness boundaries; run the unchanged local package gate; then perform the final acceptance checklist on a separate Windows laptop. Hosted identity, subscriptions, public intake and provider webhooks are separate expansions and do not block the private single-laptop milestone.

## Complete small-business operating system expansion (2026-11-26)

The approved module boundaries and dependency order are in `CAPABILITY_MAP.md`. Each module gets an approved `SPEC-<module>.md` before implementation. `financial-core` is first because invoices, expenses, POS, inventory valuation and financial reporting must share one immutable money and posting contract.

Implementation order: financial ledger foundation → quote-to-cash → payables and reports → POS and inventory → job costing and recurrence → hosted client access and communications → approval-gated social publishing → team/mobile sync → consolidated insights. Every slice remains local-first, owner-scoped, backup-compatible and independently revertible. Provider effects remain disabled until their exact-content approval, idempotency and reconciliation paths pass tests.

Financial checkpoints: establish the immutable ledger store; add reversals and period locks; expose authenticated paginated APIs; include ledger data in encrypted recovery/export; then build the owner UI. The first store slice must prove exact integer balance, tenant isolation, idempotency, concurrency, restart and tamper detection before any invoice or POS record posts to it.

### Expenses and payables slice (2026-11-27)

Contract: `SPEC-expenses-payables.md`. This slice follows the approved dependency order after financial-core and quote-to-cash.

1. Build and test the owner-scoped supplier/bill/payment store with ledger receipts, reversal, aging and restart reconciliation.
2. Expose authenticated APIs, audit events, overdue tasks and workspace export; verify through a real local server.
3. Add the Payables dashboard workflow and navigation; run lint, production build, foundation and desktop gates.
4. Rebuild the portable artifact only after the source checkpoint is clean; signing and recipient-laptop acceptance remain separate release gates.

Risks: duplicate supplier references and concurrent payments are rejected through owner-scoped uniqueness, request digests and serialized state commits; a staged record survives ledger interruption and is reconciled on startup; tax filing and external money movement remain explicitly out of scope.

### Financial reports slice (2026-11-27)

Contract: `SPEC-financial-reports.md`. Build read-only deterministic reports on the verified ledger before bank reconciliation or POS adds more posting sources.

1. [x] Test and implement pure general-ledger, P&L and balance-sheet derivation plus formula-safe CSV.
2. [x] Add authenticated owner-isolated report/export routes and real-server acceptance.
3. [x] Add the Financial Reports dashboard route, filters and drill-down.
4. Run focused, foundation, full, lint, production-build and desktop gates; rebuild the portable artifact from a clean checkpoint.

Cash flow, comparisons, budgets and statutory reports remain later reviewed slices. Reports must expose any imbalance rather than compensating for it silently.

## Feature-by-feature queue (2026-10-18)

The ordered inventory and research log live in `docs/archive/FEATURE_RESEARCH_BUILD_2026-10-18.md`. For each feature: verify the current code, inspect current company/product and repository evidence with REA, implement one vertical slice, run focused and E2E checks, record remaining gaps. Do not claim competitor parity from a marketing page or local tests as live-provider acceptance.

First slice delivered: owner-managed CRM appointments linked to a contact and optionally a lead. Acceptance covers create, revise, cancel/complete, overlap prevention, workspace isolation, restart, CRM display and export.

Second slice delivered: owner-offered public booking link, atomic contact/lead/appointment claim, fixed consent receipt, idempotent retry and per-peer rate limit. Next slice: hosted identity and transactional tenant storage; external calendar sync and provider messaging remain separately gated by provider credentials and a named host.
