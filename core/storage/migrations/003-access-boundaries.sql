-- Application queries must not receive identity or operator privileges from broad grants.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM businessos_app, businessos_readonly;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM businessos_app, businessos_readonly;
GRANT USAGE ON SCHEMA public TO businessos_app, businessos_readonly;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenants, catalog_items, workbooks,
  tenant_packages, pricing_runs, seo_audits, search_console_imports,
  seo_opportunities, seo_experiments, workflow_runs, agent_plans, tasks,
  brain_records, brain_skills, semantic_documents, plugin_installations,
  credential_vault, pointai_playbooks, audit_log TO businessos_app;
GRANT SELECT ON tenants, catalog_items, workbooks, tenant_packages, pricing_runs,
  seo_audits, search_console_imports, seo_opportunities, seo_experiments,
  workflow_runs, agent_plans, tasks, brain_records, brain_skills,
  semantic_documents, plugin_installations, pointai_playbooks TO businessos_readonly;

CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS UUID
  LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
    SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::UUID;
  $$;

DROP POLICY pointai_playbooks_isolation ON pointai_playbooks;
CREATE POLICY pointai_playbooks_isolation ON pointai_playbooks
  USING (entry->>'tenantId' = current_tenant_id()::text AND split_part(key, '|', 1) = current_tenant_id()::text)
  WITH CHECK (entry->>'tenantId' = current_tenant_id()::text AND split_part(key, '|', 1) = current_tenant_id()::text);
DROP POLICY audit_log_isolation ON audit_log;
CREATE POLICY audit_log_isolation ON audit_log
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE catalog_items FORCE ROW LEVEL SECURITY;
ALTER TABLE workbooks FORCE ROW LEVEL SECURITY;
ALTER TABLE tenant_packages FORCE ROW LEVEL SECURITY;
ALTER TABLE pricing_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE seo_audits FORCE ROW LEVEL SECURITY;
ALTER TABLE search_console_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE seo_opportunities FORCE ROW LEVEL SECURITY;
ALTER TABLE seo_experiments FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE agent_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE brain_records FORCE ROW LEVEL SECURITY;
ALTER TABLE brain_skills FORCE ROW LEVEL SECURITY;
ALTER TABLE semantic_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE plugin_installations FORCE ROW LEVEL SECURITY;
ALTER TABLE credential_vault FORCE ROW LEVEL SECURITY;
ALTER TABLE pointai_playbooks FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
