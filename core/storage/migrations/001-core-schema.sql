-- Migration 001: Core schema for BusinessOS PostgreSQL backend
-- Run order: 1
-- This schema matches the JSON store structure exactly

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Schema migrations tracking
CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(255) PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    description TEXT
);

-- ============================================================
-- IDENTITY
-- ============================================================

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email CITEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- ============================================================
-- TENANTS (workspace-per-owner)
-- ============================================================

CREATE TABLE tenants (
    owner_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    profile JSONB NOT NULL DEFAULT '{}',
    environment TEXT NOT NULL DEFAULT 'development',
    external_writes_enabled BOOLEAN NOT NULL DEFAULT false,
    ai_mode TEXT NOT NULL DEFAULT 'balanced',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Catalog items (tenant-scoped)
CREATE TABLE catalog_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Uncategorized',
    price NUMERIC,
    cost NUMERIC,
    currency TEXT NOT NULL DEFAULT 'INR',
    unit TEXT NOT NULL DEFAULT 'item',
    attributes JSONB NOT NULL DEFAULT '{}',
    active BOOLEAN NOT NULL DEFAULT true,
    source TEXT NOT NULL DEFAULT 'catalog import',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (owner_id, sku)
);

CREATE INDEX idx_catalog_owner ON catalog_items(owner_id);

-- Workbook (dynamic columns/rows)
CREATE TABLE workbooks (
    owner_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data JSONB NOT NULL DEFAULT '{"columns":[],"rows":[],"merges":[]}',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Packages (first-party package installs per tenant)
CREATE TABLE tenant_packages (
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    id TEXT NOT NULL,
    version TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'enabled',
    capabilities JSONB NOT NULL DEFAULT '[]',
    history JSONB,
    installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (owner_id, type, id)
);

-- Pricing runs history
CREATE TABLE pricing_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    result JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_pricing_owner ON pricing_runs(owner_id);

-- SEO audits history
CREATE TABLE seo_audits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    result JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_seo_owner ON seo_audits(owner_id);

-- Search Console imports
CREATE TABLE search_console_imports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    snapshot JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_gsc_owner ON search_console_imports(owner_id);

-- SEO opportunities
CREATE TABLE seo_opportunities (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_seo_opp_owner ON seo_opportunities(owner_id);

-- SEO experiments
CREATE TABLE seo_experiments (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_seo_exp_owner ON seo_experiments(owner_id);

-- ============================================================
-- AUDIT LOG (append-only, tamper-evident)
-- ============================================================

CREATE TABLE audit_log (
    id BIGSERIAL PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    action TEXT NOT NULL,
    actor TEXT,
    tenant_id UUID REFERENCES users(id) ON DELETE SET NULL,
    payload JSONB,
    previous_hash CHAR(64),
    hash CHAR(64) NOT NULL
);

CREATE INDEX idx_audit_tenant ON audit_log(tenant_id);
CREATE INDEX idx_audit_action ON audit_log(action);
CREATE INDEX idx_audit_time ON audit_log(timestamp);

-- ============================================================
-- WORKFLOWS (with idempotency & approval gates)
-- ============================================================

CREATE TABLE workflow_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    capability TEXT,
    input JSONB NOT NULL DEFAULT '{}',
    preview JSONB,
    evidence JSONB NOT NULL DEFAULT '[]',
    expected_effect TEXT,
    old_value JSONB,
    new_value JSONB,
    idempotency_key TEXT NOT NULL,
    risk TEXT NOT NULL,
    policy JSONB NOT NULL,
    status TEXT NOT NULL, -- created, awaiting-approval, completed, rejected, blocked, failed
    attempts INT NOT NULL DEFAULT 0,
    checkpoints JSONB NOT NULL DEFAULT '[]',
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ
);

-- Critical: prevents duplicate actions
CREATE UNIQUE INDEX idx_workflow_idempotency ON workflow_runs(tenant_id, idempotency_key)
    WHERE status NOT IN ('failed', 'rejected');

-- Fast "Needs You" list
CREATE INDEX idx_workflow_pending ON workflow_runs(tenant_id, created_at DESC)
    WHERE status = 'awaiting-approval';

CREATE INDEX idx_workflow_tenant_status ON workflow_runs(tenant_id, status);

-- ============================================================
-- AGENT PLANS
-- ============================================================

CREATE TABLE agent_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'proposed', -- proposed, approved, rejected
    workflow_id UUID REFERENCES workflow_runs(id) ON DELETE SET NULL,
    comment TEXT,
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_agent_plan_tenant ON agent_plans(tenant_id);

-- ============================================================
-- TASKS
-- ============================================================

CREATE TABLE tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    detail TEXT,
    due_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'open', -- open, done, dismissed
    source TEXT NOT NULL DEFAULT 'owner',
    plugin_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX idx_tasks_tenant_status ON tasks(tenant_id, status);
CREATE INDEX idx_tasks_due ON tasks(tenant_id, due_at) WHERE due_at IS NOT NULL;

-- ============================================================
-- COMPANY BRAIN
-- ============================================================

CREATE TABLE brain_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('fact','policy','procedure','decision','learning','metric')),
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'owner input',
    confidence NUMERIC NOT NULL DEFAULT 1 CHECK (confidence >= 0 AND confidence <= 1),
    status TEXT NOT NULL DEFAULT 'verified' CHECK (status IN ('verified','fresh','possibly-stale','stale','conflicting','inferred','suggested')),
    tags TEXT[] NOT NULL DEFAULT '{}',
    verified_by TEXT,
    evidence JSONB NOT NULL DEFAULT '[]',
    valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valid_to TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_brain_tenant ON brain_records(tenant_id);
CREATE INDEX idx_brain_key ON brain_records(tenant_id, key);
CREATE INDEX idx_brain_type_status ON brain_records(tenant_id, type, status);
CREATE INDEX idx_brain_valid ON brain_records(tenant_id, valid_from, valid_to);

-- Skills
CREATE TABLE brain_skills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    required_context JSONB NOT NULL DEFAULT '[]',
    guardrails JSONB NOT NULL DEFAULT '[]',
    steps JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_brain_skills_tenant ON brain_skills(tenant_id);

-- ============================================================
-- SEMANTIC INDEX (metadata only; vectors in Qdrant/Chroma)
-- ============================================================

CREATE TABLE semantic_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT,
    body TEXT NOT NULL,
    chunk_index INT NOT NULL DEFAULT 0,
    vector_ref TEXT, -- reference to vector store point ID
    metadata JSONB NOT NULL DEFAULT '{}',
    embedding JSONB, -- cached embedding for small-scale / fallback
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_semantic_tenant ON semantic_documents(tenant_id);
CREATE INDEX idx_semantic_type ON semantic_documents(tenant_id, (metadata->>'type'));

-- ============================================================
-- MARKETPLACE / PLUGINS
-- ============================================================

CREATE TABLE marketplace_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending-review',
    compatibility JSONB,
    capabilities JSONB NOT NULL DEFAULT '[]',
    permissions JSONB NOT NULL DEFAULT '[]',
    install_mode TEXT NOT NULL DEFAULT 'adapter-required',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE plugin_installations (
    tenant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plugin_id TEXT NOT NULL,
    version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'installed', -- installed, enabled, disabled
    capabilities JSONB NOT NULL DEFAULT '[]',
    permissions JSONB NOT NULL DEFAULT '[]',
    installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, plugin_id)
);

-- ============================================================
-- CREDENTIAL VAULT (encrypted entries only; key never in DB)
-- ============================================================

CREATE TABLE credential_vault (
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    iv TEXT NOT NULL,
    tag TEXT NOT NULL,
    value TEXT NOT NULL, -- hex-encoded ciphertext
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (owner_id, provider)
);

-- ============================================================
-- PLUGIN REGISTRY (Operator console)
-- ============================================================

CREATE TABLE plugin_registry_plugins (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'uncategorized',
    publisher TEXT NOT NULL DEFAULT 'BusinessOS',
    visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
    tenants UUID[] NOT NULL DEFAULT '{}',
    required_plan TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','deprecated')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE plugin_registry_versions (
    plugin_id TEXT NOT NULL REFERENCES plugin_registry_plugins(id) ON DELETE CASCADE,
    version TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('development','alpha','beta','stable')),
    minimum_core_version TEXT NOT NULL DEFAULT '0.1.0',
    dependencies JSONB NOT NULL DEFAULT '[]',
    permissions JSONB NOT NULL DEFAULT '[]',
    capabilities JSONB NOT NULL DEFAULT '[]',
    notes TEXT,
    files JSONB NOT NULL,
    checksum TEXT NOT NULL,
    signature TEXT,
    blocked BOOLEAN NOT NULL DEFAULT false,
    blocked_reason TEXT,
    critical BOOLEAN NOT NULL DEFAULT false,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (plugin_id, version)
);

CREATE TABLE plugin_registry_rollouts (
    plugin_id TEXT NOT NULL,
    version TEXT NOT NULL,
    stages JSONB NOT NULL DEFAULT '[{"percent":100}]',
    stage_index INT NOT NULL DEFAULT 0,
    paused BOOLEAN NOT NULL DEFAULT false,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (plugin_id, version),
    FOREIGN KEY (plugin_id, version) REFERENCES plugin_registry_versions(plugin_id, version) ON DELETE CASCADE
);

-- ============================================================
-- REVIEW QUEUE (Operator)
-- ============================================================

CREATE TABLE review_queue (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plugin_id TEXT NOT NULL,
    version TEXT NOT NULL,
    requested_by TEXT NOT NULL DEFAULT 'operator',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    inspection JSONB NOT NULL,
    approved_by TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_review_status ON review_queue(status);

-- ============================================================
-- TENANT MANAGER (Operator)
-- ============================================================

CREATE TABLE operator_tenants (
    tenant_id TEXT PRIMARY KEY,
    company_name TEXT,
    plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','starter','growth','pro')),
    channel TEXT NOT NULL DEFAULT 'stable' CHECK (channel IN ('development','alpha','beta','stable')),
    entitlements TEXT[] NOT NULL DEFAULT '{}',
    users JSONB NOT NULL DEFAULT '[]',
    assignments JSONB NOT NULL DEFAULT '[]',
    feature_flags JSONB NOT NULL DEFAULT '{}',
    core_version TEXT,
    plugins JSONB NOT NULL DEFAULT '[]',
    health_state TEXT NOT NULL DEFAULT 'unknown',
    last_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- POINTAI PLAYBOOK CACHE
-- ============================================================

CREATE TABLE pointai_playbooks (
    key TEXT PRIMARY KEY,
    entry JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
