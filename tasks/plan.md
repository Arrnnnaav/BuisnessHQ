# E2E product build

Started 2026-10-12, authorized by the owner to apply the release work and begin building an E2E shippable product. Product scope and acceptance gates remain in `docs/SHIP_PLAN.md`; competitor gaps inform priorities, not a commitment to build every competitor feature.

Build order: data durability → protected recoverable identity → transaction-safe website approvals → connected UIBuilder improvements → recurring monitoring/results → billing and lead intake. Preserve pre-existing work. Do not promote production readiness based only on mocks or environment attestations.

Delivered so far: runtime/account hardening, encrypted stopped-writer backup/restore, seven onboarding packs, manual CRM/projects/quotations, durable Git execution claims and an owner-recorded visibility log. See `tasks/todo.md` and the build progress report for evidence. Next: hosted identity/storage, UIBuilder artifact lifecycle, durable recurring work, lead intake/booking and commercial acceptance. Atomic file replacement and local queues do not establish cross-process transactions; incomplete PostgreSQL adapters remain disabled.

Verification uses isolated temporary data and synthetic owners. Live customer data, publication, payments and deployment acceptance require named configured environments.

## Feature-by-feature queue (2026-10-18)

The ordered inventory and research log live in `docs/FEATURE_RESEARCH_BUILD_2026-10-18.md`. For each feature: verify the current code, inspect current company/product and repository evidence with REA, implement one vertical slice, run focused and E2E checks, record remaining gaps. Do not claim competitor parity from a marketing page or local tests as live-provider acceptance.

First slice delivered: owner-managed CRM appointments linked to a contact and optionally a lead. Acceptance covers create, revise, cancel/complete, overlap prevention, workspace isolation, restart, CRM display and export.

Second slice delivered: owner-offered public booking link, atomic contact/lead/appointment claim, fixed consent receipt, idempotent retry and per-peer rate limit. Next slice: hosted identity and transactional tenant storage; external calendar sync and provider messaging remain separately gated by provider credentials and a named host.
