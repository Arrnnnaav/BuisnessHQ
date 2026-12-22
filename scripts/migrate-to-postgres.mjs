import { mkdir, readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";
import { randomUUID, createHash } from "node:crypto";

const { Pool } = pg;

async function migrateJsonToPostgres() {
  const connectionString = process.env.DATABASE_URL ?? "postgres://businessos:businessos@localhost:5432/businessos";
  const dataRoot = process.env.BUSINESSOS_DATA_ROOT ?? resolve(process.cwd(), "data");
  const pool = new Pool({ connectionString, max: 10 });

  console.log(`Migrating data from ${dataRoot} to PostgreSQL`);

  try {
    // Get all JSON state files
    const files = await readdir(dataRoot);
    const jsonFiles = files.filter(f => f.endsWith(".json") || f.endsWith(".jsonl"));
    // Reject unsupported task sync state before making any database changes.
    const tasksData = jsonFiles.includes("tasks.json") ? JSON.parse(await readFile(resolve(dataRoot, "tasks.json"), "utf8")) : null;
    if (jsonFiles.includes("tasks.json") && !Array.isArray(tasksData)) throw new Error("Task sync state cannot be migrated to PostgreSQL yet; keep the original workspace and contact support.");

    let totalRecords = 0;

    // 1. Users & Sessions (auth.json)
    if (jsonFiles.includes("auth.json")) {
      console.log("  [1/14] Migrating users & sessions...");
      const authData = JSON.parse(await readFile(resolve(dataRoot, "auth.json"), "utf8"));
      for (const user of authData.users ?? []) {
        await pool.query(`
          INSERT INTO users (id, email, name, password_hash, salt, created_at)
          VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, salt = EXCLUDED.salt
        `, [user.id, user.email, user.name, user.passwordHash, user.salt, user.createdAt]);
        totalRecords++;
      }
      // Sessions are not migrated (ephemeral)
    }

    // 2. Tenants (tenants.json)
    if (jsonFiles.includes("tenants.json")) {
      console.log("  [2/14] Migrating tenants...");
      const tenantsData = JSON.parse(await readFile(resolve(dataRoot, "tenants.json"), "utf8"));
      for (const tenant of tenantsData.tenants ?? []) {
        const ownerId = tenant.ownerId;

        // Main tenant record
        await pool.query(`
          INSERT INTO tenants (owner_id, profile, environment, external_writes_enabled, ai_mode, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (owner_id) DO UPDATE SET
            profile = EXCLUDED.profile,
            environment = EXCLUDED.environment,
            external_writes_enabled = EXCLUDED.external_writes_enabled,
            ai_mode = EXCLUDED.ai_mode,
            updated_at = EXCLUDED.updated_at
        `, [
          ownerId,
          JSON.stringify(tenant.profile),
          tenant.profile?.environment ?? "development",
          tenant.profile?.externalWritesEnabled ?? false,
          tenant.profile?.aiMode ?? "balanced",
          tenant.createdAt,
          tenant.updatedAt
        ]);
        totalRecords++;

        // Catalog items
        for (const item of tenant.catalog ?? []) {
          await pool.query(`
            INSERT INTO catalog_items (owner_id, sku, name, description, category, price, cost, currency, unit, attributes, active, source, updated_at, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            ON CONFLICT (owner_id, sku) DO UPDATE SET
              name = EXCLUDED.name,
              description = EXCLUDED.description,
              category = EXCLUDED.category,
              price = EXCLUDED.price,
              cost = EXCLUDED.cost,
              currency = EXCLUDED.currency,
              unit = EXCLUDED.unit,
              attributes = EXCLUDED.attributes,
              active = EXCLUDED.active,
              source = EXCLUDED.source,
              updated_at = EXCLUDED.updated_at
          `, [
            ownerId, item.sku, item.name, item.description, item.category,
            item.price, item.cost, item.currency, item.unit,
            JSON.stringify(item.attributes ?? {}), item.active !== false,
            item.source ?? "catalog import", item.updatedAt, item.createdAt
          ]);
          totalRecords++;
        }

        // Workbook
        if (tenant.workbook) {
          await pool.query(`
            INSERT INTO workbooks (owner_id, data, updated_at)
            VALUES ($1, $2, $3)
            ON CONFLICT (owner_id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
          `, [ownerId, JSON.stringify(tenant.workbook), tenant.updatedAt]);
          totalRecords++;
        }

        // Tenant packages
        for (const pkg of tenant.packages ?? []) {
          await pool.query(`
            INSERT INTO tenant_packages (owner_id, type, id, version, state, capabilities, history, installed_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (owner_id, type, id) DO UPDATE SET
              version = EXCLUDED.version,
              state = EXCLUDED.state,
              capabilities = EXCLUDED.capabilities,
              history = EXCLUDED.history,
              updated_at = EXCLUDED.updated_at
          `, [
            ownerId, pkg.type, pkg.id, pkg.version, pkg.state,
            JSON.stringify(pkg.capabilities ?? []), JSON.stringify(pkg.history ?? []),
            pkg.installedAt, pkg.updatedAt
          ]);
          totalRecords++;
        }

        // Pricing runs
        for (const run of tenant.pricingRuns ?? []) {
          await pool.query(`
            INSERT INTO pricing_runs (owner_id, result, created_at)
            VALUES ($1, $2, $3)
            ON CONFLICT DO NOTHING
          `, [ownerId, JSON.stringify(run), run.createdAt]);
          totalRecords++;
        }

        // SEO audits
        for (const audit of tenant.seoAudits ?? []) {
          await pool.query(`
            INSERT INTO seo_audits (owner_id, result, created_at)
            VALUES ($1, $2, $3)
            ON CONFLICT DO NOTHING
          `, [ownerId, JSON.stringify(audit), audit.createdAt]);
          totalRecords++;
        }

        // Search Console imports
        for (const import_ of tenant.searchConsoleImports ?? []) {
          await pool.query(`
            INSERT INTO search_console_imports (owner_id, snapshot, created_at)
            VALUES ($1, $2, $3)
            ON CONFLICT DO NOTHING
          `, [ownerId, JSON.stringify(import_), import_.importedAt]);
          totalRecords++;
        }

        // SEO opportunities
        for (const opp of tenant.seoOpportunities ?? []) {
          await pool.query(`
            INSERT INTO seo_opportunities (id, owner_id, data, updated_at)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
          `, [opp.id, ownerId, JSON.stringify(opp), opp.updatedAt ?? new Date().toISOString()]);
          totalRecords++;
        }

        // SEO experiments
        for (const exp of tenant.seoExperiments ?? []) {
          await pool.query(`
            INSERT INTO seo_experiments (id, owner_id, data, updated_at)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
          `, [exp.id, ownerId, JSON.stringify(exp), exp.updatedAt ?? new Date().toISOString()]);
          totalRecords++;
        }
      }
    }

    // 3. Audit log (audit.jsonl - line-delimited)
    if (jsonFiles.includes("audit.jsonl")) {
      console.log("  [3/14] Migrating audit log...");
      const auditContent = await readFile(resolve(dataRoot, "audit.jsonl"), "utf8");
      const lines = auditContent.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          const hash = entry.hash ?? createHash("sha256").update(JSON.stringify(entry)).digest("hex");
          await pool.query(`
            INSERT INTO audit_log (id, timestamp, action, actor, tenant_id, payload, previous_hash, hash)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT DO NOTHING
          `, [
            entry.id ?? randomUUID(),
            entry.timestamp ?? new Date().toISOString(),
            entry.action,
            entry.actor,
            entry.ownerId ?? entry.tenantId ?? null,
            JSON.stringify(entry),
            entry.previousHash ?? null,
            hash
          ]);
          totalRecords++;
        } catch (e) {
          console.warn(`    Skipping malformed audit line: ${e.message}`);
        }
      }
    }

    // 4. Workflows (workflows.json)
    if (jsonFiles.includes("workflows.json")) {
      console.log("  [4/14] Migrating workflows...");
      const workflowsData = JSON.parse(await readFile(resolve(dataRoot, "workflows.json"), "utf8"));
      for (const run of workflowsData) {
        await pool.query(`
          INSERT INTO workflow_runs (id, tenant_id, action, capability, input, preview, evidence, expected_effect, old_value, new_value, idempotency_key, risk, policy, status, attempts, checkpoints, comment, created_at, updated_at, decided_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
          ON CONFLICT (id) DO UPDATE SET
            status = EXCLUDED.status,
            decided_at = EXCLUDED.decided_at,
            updated_at = EXCLUDED.updated_at,
            comment = EXCLUDED.comment,
            checkpoints = EXCLUDED.checkpoints
        `, [
          run.id, run.tenantId, run.action, run.capability,
          JSON.stringify(run.input ?? {}), JSON.stringify(run.preview ?? null),
          JSON.stringify(run.evidence ?? []), run.expectedEffect,
          JSON.stringify(run.oldValue ?? null), JSON.stringify(run.newValue ?? null),
          run.idempotencyKey, run.risk, JSON.stringify(run.policy),
          run.status, run.attempts ?? 0,
          JSON.stringify(run.checkpoints ?? []), run.comment,
          run.createdAt, run.updatedAt, run.decidedAt ?? null
        ]);
        totalRecords++;
      }
    }

    // 5. Agent Plans (agent-plans.json)
    if (jsonFiles.includes("agent-plans.json")) {
      console.log("  [5/14] Migrating agent plans...");
      const plansData = JSON.parse(await readFile(resolve(dataRoot, "agent-plans.json"), "utf8"));
      for (const plan of plansData) {
        await pool.query(`
          INSERT INTO agent_plans (id, tenant_id, plan, status, workflow_id, comment, decided_at, created_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, decided_at = EXCLUDED.decided_at, comment = EXCLUDED.comment
        `, [plan.id, plan.tenantId, JSON.stringify(plan), plan.status, plan.workflowId, plan.comment, plan.decidedAt, plan.createdAt, plan.updatedAt]);
        totalRecords++;
      }
    }

    // 6. Tasks (tasks.json)
    if (jsonFiles.includes("tasks.json")) {
      console.log("  [6/14] Migrating tasks...");
      for (const task of tasksData) {
        await pool.query(`
          INSERT INTO tasks (id, tenant_id, title, detail, due_at, status, source, plugin_id, created_at, completed_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, completed_at = EXCLUDED.completed_at
        `, [task.id, task.tenantId, task.title, task.detail, task.dueAt, task.status, task.source, task.pluginId, task.createdAt, task.completedAt]);
        totalRecords++;
      }
    }

    // 7. Company Brain (data/tenants/*/company-brain.json)
    console.log("  [7/14] Migrating Company Brain...");
    const tenantsDir = resolve(dataRoot, "tenants");
    let tenantDirs = [];
    try {
      tenantDirs = await readdir(tenantsDir);
      for (const tenantDir of tenantDirs) {
        const brainFile = resolve(tenantsDir, tenantDir, "company-brain.json");
        try {
          const brainData = JSON.parse(await readFile(brainFile, "utf8"));
          for (const record of brainData.records ?? []) {
            await pool.query(`
              INSERT INTO brain_records (id, tenant_id, type, key, value, source, confidence, status, tags, verified_by, evidence, valid_from, valid_to, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
              ON CONFLICT (id) DO UPDATE SET
                value = EXCLUDED.value, status = EXCLUDED.status, updated_at = EXCLUDED.updated_at
            `, [record.id, tenantDir, record.type, record.key, record.value, record.source, record.confidence, record.status, record.tags ?? [], record.verifiedBy, JSON.stringify(record.evidence ?? []), record.validFrom, record.validTo, record.createdAt, record.updatedAt]);
            totalRecords++;
          }
          for (const skill of brainData.skills ?? []) {
            await pool.query(`
              INSERT INTO brain_skills (id, tenant_id, name, description, required_context, guardrails, steps, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
              ON CONFLICT (id) DO UPDATE SET updated_at = EXCLUDED.updated_at
            `, [skill.id, tenantDir, skill.name, skill.description, JSON.stringify(skill.requiredContext ?? []), JSON.stringify(skill.guardrails ?? []), JSON.stringify(skill.steps), skill.createdAt, skill.updatedAt]);
            totalRecords++;
          }
        } catch (e) {
          if (e.code !== "ENOENT") console.warn(`    Skipping ${tenantDir}: ${e.message}`);
        }
      }
    } catch (e) {
      console.warn("    No tenants directory found");
    }

    // 8. Semantic Index (data/tenants/*/semantic-index.json)
    console.log("  [8/14] Migrating Semantic Index...");
    try {
      for (const tenantDir of tenantDirs) {
        const semFile = resolve(tenantsDir, tenantDir, "semantic-index.json");
        try {
          const semData = JSON.parse(await readFile(semFile, "utf8"));
          for (const doc of semData.documents ?? []) {
            await pool.query(`
              INSERT INTO semantic_documents (id, tenant_id, title, body, chunk_index, vector_ref, metadata, embedding, created_at, updated_at)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
              ON CONFLICT (id) DO UPDATE SET metadata = EXCLUDED.metadata, updated_at = EXCLUDED.updated_at
            `, [doc.id, tenantDir, doc.title, doc.text, doc.chunkIndex ?? 0, doc.vectorRef, JSON.stringify(doc.metadata ?? {}), JSON.stringify(doc.embedding ?? null), doc.createdAt ?? new Date().toISOString(), doc.updatedAt ?? new Date().toISOString()]);
            totalRecords++;
          }
        } catch (e) {
          if (e.code !== "ENOENT") console.warn(`    Skipping ${tenantDir} semantic: ${e.message}`);
        }
      }
    } catch (e) {
      console.warn("    No semantic indexes found");
    }

    // 9. Marketplace (marketplace.json)
    if (jsonFiles.includes("marketplace.json")) {
      console.log("  [9/14] Migrating marketplace...");
      const marketplaceData = JSON.parse(await readFile(resolve(dataRoot, "marketplace.json"), "utf8"));
      for (const entry of marketplaceData) {
        await pool.query(`
          INSERT INTO marketplace_sources (id, url, status, compatibility, capabilities, permissions, install_mode, created_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status
        `, [entry.id, entry.source?.url, entry.status, JSON.stringify(entry.compatibility), JSON.stringify(entry.capabilities ?? []), JSON.stringify(entry.permissions ?? []), entry.installMode, entry.createdAt]);
        totalRecords++;
      }
    }

    // 10. Plugin Installations (installations.json)
    if (jsonFiles.includes("installations.json")) {
      console.log("  [10/14] Migrating plugin installations...");
      const installsData = JSON.parse(await readFile(resolve(dataRoot, "installations.json"), "utf8"));
      for (const inst of installsData) {
        await pool.query(`
          INSERT INTO plugin_installations (tenant_id, plugin_id, version, state, capabilities, permissions, installed_at, updated_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          ON CONFLICT (tenant_id, plugin_id) DO UPDATE SET
            version = EXCLUDED.version, state = EXCLUDED.state, updated_at = EXCLUDED.updated_at
        `, [inst.tenantId, inst.pluginId, inst.version, inst.state, JSON.stringify(inst.capabilities ?? []), JSON.stringify(inst.permissions ?? []), inst.installedAt, inst.updatedAt]);
        totalRecords++;
      }
    }

    // 11. Credential Vault (vault.json)
    if (jsonFiles.includes("vault.json")) {
      console.log("  [11/14] Migrating credential vault...");
      const vaultData = JSON.parse(await readFile(resolve(dataRoot, "vault.json"), "utf8"));
      for (const [key, entry] of Object.entries(vaultData)) {
        const [ownerId, provider] = key.split(":");
        if (ownerId && provider) {
          await pool.query(`
            INSERT INTO credential_vault (owner_id, provider, iv, tag, value, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (owner_id, provider) DO UPDATE SET
              iv = EXCLUDED.iv, tag = EXCLUDED.tag, value = EXCLUDED.value, updated_at = EXCLUDED.updated_at
          `, [ownerId, provider, entry.iv, entry.tag, entry.value, entry.updatedAt]);
          totalRecords++;
        }
      }
    }

    // 12. Plugin Registry (control-plane/*.json)
    console.log("  [12/14] Migrating plugin registry...");
    const cpDir = resolve(dataRoot, "control-plane");
    try {
      // registry.json
      const registryFile = resolve(cpDir, "registry.json");
      try {
        const registryData = JSON.parse(await readFile(registryFile, "utf8"));
        for (const plugin of registryData.plugins ?? []) {
          await pool.query(`
            INSERT INTO plugin_registry_plugins (id, name, description, category, publisher, visibility, tenants, required_plan, status, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (id) DO UPDATE SET
              name = EXCLUDED.name, status = EXCLUDED.status, visibility = EXCLUDED.visibility
          `, [plugin.id, plugin.name, plugin.description, plugin.category, plugin.publisher, plugin.visibility, plugin.tenants ?? [], plugin.requiredPlan, plugin.status, plugin.createdAt]);
          totalRecords++;
        }
        for (const version of registryData.versions ?? []) {
          await pool.query(`
            INSERT INTO plugin_registry_versions (plugin_id, version, channel, minimum_core_version, dependencies, permissions, capabilities, notes, files, checksum, signature, blocked, blocked_reason, critical, published_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
            ON CONFLICT (plugin_id, version) DO UPDATE SET blocked = EXCLUDED.blocked
          `, [version.pluginId, version.version, version.channel, version.minimumCoreVersion, JSON.stringify(version.dependencies ?? []), JSON.stringify(version.permissions ?? []), JSON.stringify(version.capabilities ?? []), version.notes, JSON.stringify(version.files ?? {}), version.checksum, version.signature, version.blocked, version.blockedReason, version.critical, version.publishedAt]);
          totalRecords++;
        }
        for (const rollout of registryData.rollouts ?? []) {
          await pool.query(`
            INSERT INTO plugin_registry_rollouts (plugin_id, version, stages, stage_index, paused, started_at)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (plugin_id, version) DO UPDATE SET stage_index = EXCLUDED.stage_index, paused = EXCLUDED.paused
          `, [rollout.pluginId, rollout.version, JSON.stringify(rollout.stages), rollout.stageIndex, rollout.paused, rollout.startedAt]);
          totalRecords++;
        }
      } catch (e) { if (e.code !== "ENOENT") console.warn(`    registry: ${e.message}`); }

      // packages.json (first-party)
      const packagesFile = resolve(cpDir, "packages.json");
      try {
        const packagesData = JSON.parse(await readFile(packagesFile, "utf8"));
        for (const pkg of packagesData) {
          const digest = createHash("sha256").update(JSON.stringify(pkg)).digest("hex");
          await pool.query(`
            INSERT INTO plugin_registry_plugins (id, name, description, category, publisher, visibility, status)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (id) DO NOTHING
          `, [pkg.id, pkg.id, `${pkg.type} package`, pkg.type, "GhostCursor", "public", "published"]);
          await pool.query(`
            INSERT INTO plugin_registry_versions (plugin_id, version, channel, capabilities, permissions, dependencies, files, checksum)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (plugin_id, version) DO NOTHING
          `, [pkg.id, pkg.version, "stable", JSON.stringify(pkg.capabilities ?? []), "[]", "[]", "{}", digest]);
          totalRecords++;
        }
      } catch (e) { if (e.code !== "ENOENT") console.warn(`    packages: ${e.message}`); }

      // review-queue.json
      const reviewFile = resolve(cpDir, "review-queue.json");
      try {
        const reviewData = JSON.parse(await readFile(reviewFile, "utf8"));
        for (const rec of reviewData) {
          await pool.query(`
            INSERT INTO review_queue (id, plugin_id, version, requested_by, status, inspection, approved_by, notes, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status
          `, [rec.id, rec.pluginId, rec.version, rec.requestedBy, rec.status, JSON.stringify(rec.inspection), rec.approvedBy, rec.notes, rec.createdAt, rec.updatedAt]);
          totalRecords++;
        }
      } catch (e) { if (e.code !== "ENOENT") console.warn(`    review-queue: ${e.message}`); }

      // tenants.json (operator tenants)
      const opTenantsFile = resolve(cpDir, "tenants.json");
      try {
        const opTenantsData = JSON.parse(await readFile(opTenantsFile, "utf8"));
        for (const tenant of opTenantsData) {
          await pool.query(`
            INSERT INTO operator_tenants (tenant_id, company_name, plan, channel, entitlements, users, assignments, feature_flags, core_version, plugins, health_state, last_seen_at, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
            ON CONFLICT (tenant_id) DO UPDATE SET
              company_name = EXCLUDED.company_name, plan = EXCLUDED.plan, channel = EXCLUDED.channel,
              plugins = EXCLUDED.plugins, health_state = EXCLUDED.health_state, last_seen_at = EXCLUDED.last_seen_at
          `, [tenant.tenantId, tenant.companyName, tenant.plan, tenant.channel, tenant.entitlements ?? [], JSON.stringify(tenant.users ?? []), JSON.stringify(tenant.assignments ?? []), JSON.stringify(tenant.featureFlags ?? {}), tenant.coreVersion, JSON.stringify(tenant.plugins ?? []), tenant.healthState, tenant.lastSeenAt, tenant.createdAt]);
          totalRecords++;
        }
      } catch (e) { if (e.code !== "ENOENT") console.warn(`    operator tenants: ${e.message}`); }

    } catch (e) {
      console.warn("    No control-plane directory found");
    }

    // 13. PointAI Playbooks (playbooks.json)
    if (jsonFiles.includes("playbooks.json")) {
      console.log("  [13/14] Migrating PointAI playbooks...");
      const playbooksData = JSON.parse(await readFile(resolve(dataRoot, "playbooks.json"), "utf8"));
      for (const entry of playbooksData) {
        await pool.query(`
          INSERT INTO pointai_playbooks (key, entry, updated_at)
          VALUES ($1, $2, $3)
          ON CONFLICT (key) DO UPDATE SET entry = EXCLUDED.entry, updated_at = EXCLUDED.updated_at
        `, [entry.key, JSON.stringify(entry), entry.updatedAt]);
        totalRecords++;
      }
    }

    // 14. Runtime state (runtime-state.json) - AppStore
    if (jsonFiles.includes("runtime-state.json")) {
      console.log("  [14/14] Migrating runtime state (AppStore)...");
      const appData = JSON.parse(await readFile(resolve(dataRoot, "runtime-state.json"), "utf8"));
      // AppStore is mostly UI state, not persisted to PG
      // Just log what we found
      console.log(`    Found AppStore with ${appData.brain?.length ?? 0} brain facts, ${appData.approvals?.length ?? 0} approvals, ${appData.activity?.length ?? 0} activities`);
    }

    console.log(`\n✅ Migration complete! Total records migrated: ${totalRecords}`);
  } catch (error) {
    console.error("Migration failed:", error);
    throw error;
  } finally {
    await pool.end();
  }
}

migrateJsonToPostgres().catch(err => {
  console.error("Fatal:", err);
  process.exit(1);
});
