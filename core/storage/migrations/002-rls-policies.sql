-- Migration 002: Row-Level Security (RLS) policies for tenant isolation
-- Run order: 2 (after 001-core-schema)

-- Enable RLS on all tenant-scoped tables
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE workbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE pricing_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE search_console_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_experiments ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE brain_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE brain_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE semantic_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE plugin_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE credential_vault ENABLE ROW LEVEL SECURITY;
ALTER TABLE pointai_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

-- Helper function to get current tenant from session
-- In production, this would be set by the application via SET LOCAL app.current_tenant_id = '...'
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS UUID AS $$
  SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::UUID;
$$ LANGUAGE sql SECURITY DEFINER;

-- Tenants table: users only see their own tenant record
CREATE POLICY tenant_isolation ON tenants
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- Catalog items
CREATE POLICY catalog_isolation ON catalog_items
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- Workbooks
CREATE POLICY workbook_isolation ON workbooks
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- Tenant packages
CREATE POLICY tenant_packages_isolation ON tenant_packages
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- Pricing runs
CREATE POLICY pricing_runs_isolation ON pricing_runs
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- SEO audits
CREATE POLICY seo_audits_isolation ON seo_audits
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- Search Console imports
CREATE POLICY search_console_imports_isolation ON search_console_imports
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- SEO opportunities
CREATE POLICY seo_opportunities_isolation ON seo_opportunities
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- SEO experiments
CREATE POLICY seo_experiments_isolation ON seo_experiments
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- Workflow runs
CREATE POLICY workflow_runs_isolation ON workflow_runs
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Agent plans
CREATE POLICY agent_plans_isolation ON agent_plans
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Tasks
CREATE POLICY tasks_isolation ON tasks
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Brain records
CREATE POLICY brain_records_isolation ON brain_records
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Brain skills
CREATE POLICY brain_skills_isolation ON brain_skills
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Semantic documents
CREATE POLICY semantic_documents_isolation ON semantic_documents
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Plugin installations
CREATE POLICY plugin_installations_isolation ON plugin_installations
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

-- Credential vault
CREATE POLICY credential_vault_isolation ON credential_vault
  USING (owner_id = current_tenant_id())
  WITH CHECK (owner_id = current_tenant_id());

-- PointAI playbooks
CREATE POLICY pointai_playbooks_isolation ON pointai_playbooks
  USING (true)  -- Shared cache, but tenant_id in entry key
  WITH CHECK (true);

-- Audit log: users see only their own tenant's audit entries
CREATE POLICY audit_log_isolation ON audit_log
  USING (tenant_id = current_tenant_id() OR tenant_id IS NULL);

-- Operator tables: no RLS (operator console has full access)
-- plugin_registry_plugins, plugin_registry_versions, plugin_registry_rollouts
-- review_queue, operator_tenants

-- Grant necessary permissions to application role
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO businessos_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO businessos_app;

-- The restricted read-only role is created by migration 000.
GRANT SELECT ON ALL TABLES IN SCHEMA public TO businessos_readonly;
