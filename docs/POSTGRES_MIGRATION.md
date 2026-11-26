# PostgreSQL Migration Plan

Status: schema and role isolation tested in an isolated PostgreSQL 18 database; runtime migration remains open. The current server still uses file/JSON stores and rejects `BUSINESSOS_STORAGE=postgres`.

2026-10-18 increment: `core/storage/pg-task-repository.mjs` implements tenant-scoped task create/list/status/remove/due count against the existing schema. Every operation begins a transaction, assumes the fixed `businessos_app` role, sets transaction-local tenant context and releases the connection after commit/rollback. `tests/postgres-isolation.selftest.mjs` exercises it with two synthetic owners, cross-owner mutation rejection, status filtering, due counts and a new repository instance. The test passed in an ephemeral `postgres:16-alpine` container bound to loopback port 55432; the container was stopped and the separate PostgreSQL service on port 5432 was not touched. Full `npm test`, lint and the isolated API E2E demo also passed. This repository is not wired into the live server: its callers are asynchronous and the other authoritative stores remain JSON, so enabling the mode would create a mixed, unsafe runtime. The legacy `scripts/migrate-to-postgres.mjs` still lacks an all-or-nothing transaction and complete verification; do not run it on a real workspace.

2026-10-12 verification: `000`–`003` apply with a single-connection advisory-locked runner, checksum tracking, and transaction rollback. `npm run test:postgres` exercised repeat application, failed SQL rollback, lock contention, non-owner role grants, row policies for two synthetic tenants, and transaction-scoped context. The test requires `BUSINESSOS_PG_TEST_ALLOWED=1` and `BUSINESSOS_PG_TEST_URL` pointing to the isolated local `businessos_review` database. It is intentionally separate from `npm test`; never point it at customer data.

`001-core-schema.sql` was corrected for PostgreSQL expression-index syntax and its obsolete in-file completion marker was removed. `002` now uses the restricted read-only role created in `000`; pre-existing database roles with unsafe attributes or memberships are rejected. The runner owns the checksum ledger. A database with a previously recorded checksum for a different version of these files must be reviewed and migrated explicitly; the runner fails closed rather than relabeling it. The app role can set `app.current_tenant_id` directly, so RLS is a defense layer only: the future hosted request boundary must derive and set tenant context from authenticated identity, use a non-owner role, and prevent arbitrary SQL execution. Passing the schema test does not establish hosted tenant isolation.

2026-10-11 review: adapters and SQL files exist, but the live server and operator still instantiate the original JSON services. The adapter interfaces are incompatible with several existing constructors, and the PostgreSQL backup utility contains unfinished stream code. The runtime and release preflight reject `BUSINESSOS_STORAGE=postgres`; treat the factory architecture described below as a target design. Never use a database-only backup as evidence that the current tenant data or vault has been backed up.

## 1. Goals and Non-Goals

### Goals

- Multi-user, multi-tenant deployments with safe concurrent writes.
- Durable, queryable storage for workflows, approvals, audit, Company Brain, catalog, tasks, and Semantic Index metadata.
- Transactional guarantees for stateful flows (workflow pause/resume, approval decisions, idempotency).
- Keep single-user local installs working without a database server (zero-config default).

### Non-Goals

- Replacing the vector store. Embeddings belong to Qdrant/Chroma, not Postgres (or pgvector as a deliberate later choice).
- Moving file artifacts: uploaded catalogs, images, plugin packages stay on disk/object storage; Postgres stores metadata and paths.
- Forcing Postgres into the desktop/PWA single-user install.

## 2. Storage Inventory (what exists today)

Current file-backed stores, per `apps/server.mjs` and `operator/server.mjs` wiring:

| Store | File(s) | Class | Notes |
|---|---|---|---|
| App state | `runtime-state.json` | `core/app-store.mjs` | Global runtime state |
| Audit log | `audit.jsonl` | `core/runtime/audit-log.mjs` | Append-only JSONL |
| Auth/users | `auth.json` | `core/auth/auth-service.mjs` | Owners, sessions |
| Tenants/profiles/catalog/pricing/SEO history | `tenants.json` | `core/data/tenant-store.mjs` | Per-owner aggregate |
| Credential vault | `vault.json` + `.vault-key` | `core/security/credential-vault.mjs` | Encrypted entries; key file must NOT move to DB |
| Marketplace | `marketplace.json` | `core/plugins/marketplace.mjs` | Registered repo sources |
| Control-plane packages | `control-plane/packages.json` | `core/packages/package-registry.mjs` | Signed first-party packages |
| Control-plane registry/keys | `control-plane/registry.json`, `signing-keys.json` | `core/plugins/control-plane-marketplace.mjs` | Public key pinned locally |
| Workflows | `workflows.json` | `core/runtime/workflow-engine.mjs` | Has idempotency keys, checkpoints |
| Agent plans | `agent-plans.json` | `core/agents/agent-plan-store.mjs` | Planner outputs |
| Plugin installations | `installations.json` | `core/plugins/plugin-lifecycle.mjs` | Per-tenant lifecycle |
| Tasks | `tasks.json` | `core/tasks/task-store.mjs` | Task queue state |
| Playbooks (PointAI) | `playbooks.json` | `core/guide/pointai/playbook-cache.mjs` | Cached redacted playbooks |
| Company Brain | `data/<tenantId>/company-brain.json` | `core/company_brain/engine.mjs` via `registry.mjs` | Per-tenant |
| Semantic Index | `data/<tenantId>/semantic-index.json` | `core/company_brain/semantic-index.mjs` | Per-tenant docs + vectors |
| Operator console | `operator/*.json`, `operator-audit.jsonl` | `operator/server.mjs` | Control-plane side |

## 3. Architecture Decision: Storage Adapter Layer

Introduce a `Store` interface per domain instead of rewriting call sites. Every current class already funnels through `load()`/`save()` with an in-memory `Map` — the adapter seam already exists.

```text
TenantStore (interface)
├── JsonTenantStore      (today; default for local tier)
└── PgTenantStore        (hosted tier)

WorkflowStore
├── JsonWorkflowStore
└── PgWorkflowStore      (SELECT ... FOR UPDATE for decide())
```

Selection by environment:

```text
BUSINESSOS_STORAGE=json      (default, local-first)
BUSINESSOS_STORAGE=postgres  (hosted; requires DATABASE_URL)
```

`apps/server.mjs` and `operator/server.mjs` construct the right implementation from one factory: `core/storage/index.mjs`.

Rule: **no behavior change.** Postgres is a persistence swap first; query/index optimizations come after parity tests pass.

## 4. Target Schema (v1)

Tenancy first — every business table carries `owner_id` (UUID) or `tenant_id`.

```sql
-- Identity
users (id uuid pk, email citext unique, password_hash text, name text,
       created_at timestamptz, updated_at timestamptz)
sessions (id uuid pk, user_id uuid ref, token_hash text, expires_at timestamptz)

-- Tenant aggregate (structured cols for hot fields, jsonb for the rest)
tenants (owner_id uuid pk ref users, profile jsonb, environment text,
         external_writes_enabled boolean, ai_mode text,
         created_at timestamptz, updated_at timestamptz)
catalog_items (id uuid pk, owner_id uuid ref, sku text, name text,
               category text, price numeric, cost numeric, currency text,
               active boolean, attributes jsonb, updated_at timestamptz,
               unique (owner_id, sku))
pricing_runs (id uuid pk, owner_id uuid ref, result jsonb, created_at timestamptz)
seo_audits (id uuid pk, owner_id uuid ref, result jsonb, created_at timestamptz)

-- Workflows (concurrency-critical)
workflow_runs (id uuid pk, tenant_id uuid, action text, capability text,
               status text, risk text, policy jsonb, input jsonb,
               preview jsonb, evidence jsonb, expected_effect text,
               idempotency_key text, comment text, checkpoints jsonb,
               created_at timestamptz, updated_at timestamptz,
               decided_at timestamptz,
               unique (tenant_id, idempotency_key))
  -- partial index for open work:
  create index on workflow_runs (tenant_id) where status = 'awaiting-approval';

-- Append-only
audit_log (id bigserial pk, at timestamptz, actor text, action text,
           tenant_id uuid, payload jsonb)

-- Company Brain (per-tenant, queryable)
brain_records (id uuid pk, tenant_id uuid, key text, value text,
               source text, status text, confidence numeric,
               valid_from timestamptz, valid_to timestamptz,
               created_at timestamptz, updated_at timestamptz)

-- Semantic metadata (vectors stay in the vector store)
semantic_documents (id uuid pk, tenant_id uuid, title text, body text,
                    chunk_index int, vector_ref text, metadata jsonb,
                    created_at timestamptz)

-- Platform
plugin_installations (tenant_id uuid, plugin_id text, version text,
                      status text, installed_at timestamptz,
                      primary key (tenant_id, plugin_id))
tasks (id uuid pk, tenant_id uuid, kind text, payload jsonb,
       status text, run_after timestamptz, attempts int)
agent_plans (id uuid pk, tenant_id uuid, plan jsonb, created_at timestamptz)
playbooks (key text pk, entry jsonb, updated_at timestamptz)
marketplace_sources (id uuid pk, url text, status text, meta jsonb,
                     created_at timestamptz)
```

### Deliberately NOT in Postgres

- `vault.json` contents stay encrypted blobs; migrate to Postgres only as opaque ciphertext rows, and the `.vault-key` never leaves the host (or moves to a KMS later).
- `signing-keys.json` (control-plane package trust root) stays a host file.
- Plugin package payloads (`control-plane/registry.json` file maps) stay on disk/object storage; Postgres stores digests + paths.

## 5. Migration Phases

### Phase P0 — Storage abstraction (no behavior change)
1. Create `core/storage/index.mjs` factory; move JSON persistence out of each class into `*JsonStore` adapters.
2. All 26 self-tests must pass unchanged against the JSON adapters.
3. Acceptance: `BUSINESSOS_STORAGE=json npm test` green; E2E green.

### Phase P1 — Postgres schema + adapters
1. Add `postgres` (node `pg`) dependency; migrations runner (`core/storage/migrations/` numbered SQL files, `schema_migrations` table).
2. Implement `Pg*` stores mirroring the JSON adapters method-for-method.
3. Workflow engine: wrap `decide()` in a transaction with `SELECT ... FOR UPDATE` to enforce exactly-once approval decisions; enforce `(tenant_id, idempotency_key)` uniqueness at the DB level.
4. Acceptance: `BUSINESSOS_STORAGE=postgres npm test` fully green against a local Postgres (docker-compose service `postgres:16`).

### Phase P2 — Import tooling
1. `scripts/migrate-to-postgres.mjs`: reads every JSON store, validates referential integrity (tenant exists before catalog rows, etc.), inserts in FK-safe order, verifies row counts, and writes a migration report.
2. Dry-run mode prints the mapping without writing.
3. Rollback: JSON files are never deleted by the migrator; reverting is `BUSINESSOS_STORAGE=json` again.

### Phase P3 — Hosted hardening
- Connection pooling (`pg.Pool`, max ~10 per instance), statement timeouts, `sslmode=require`.
- Row-level security as defense-in-depth on tenant tables (app still enforces `tenant_id` everywhere).
- Backup/restore: `pg_dump` schedule + a tested `scripts/restore-postgres.mjs` drill.
- Observability: slow-query logging, `pg_stat_statements`.

### Phase P4 — Deprecate dual-write
Only after P3 soak: JSON adapters remain for the local tier; hosted tier is Postgres-only.

## 6. Concurrency Semantics (things JSON cannot give you)

| Operation | JSON today | Postgres target |
|---|---|---|
| Approval decision | read-modify-write race possible | single transaction, row lock |
| Idempotent action request | in-memory scan | unique constraint violation → return existing |
| Catalog upsert (sku) | whole-file rewrite | `INSERT ... ON CONFLICT (owner_id, sku)` |
| Audit append | process-coupled append | independent writers safe |
| "Needs You" list | scan all runs | partial index, O(log n) |

## 7. Risks and Mitigations

- **SQLite drift risk is low** — there is no SQLite in the Node runtime (only inside the Python pricing staging); the seam is clean JSON files.
- **Secrets in migrations**: migrator must refuse to copy `.vault-key`, `signing-keys.json`, raw OAuth tokens (store ciphertext only).
- **Vector divergence**: semantic documents get `vector_ref`; reconciliation job compares Postgres rows vs Qdrant points.
- **Migration on a live demo tenant**: run P2 against a copy first; E2E demo must pass on Postgres before cutover.

## 8. Acceptance Criteria (definition of done)

1. `npm test` green under both storage modes.
2. `npm run test:e2e:demo` green on Postgres, including restart-resume of an awaiting-approval workflow.
3. Migrator round-trip test: JSON → Postgres → export → byte-identical logical state.
4. Two simulated tenants with concurrent approval traffic, zero cross-tenant reads (pen-test query set).
5. Restore drill: fresh machine, `pg_restore`, dashboard functional, credentials still decrypt.
