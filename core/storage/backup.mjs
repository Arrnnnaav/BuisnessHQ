#!/usr/bin/env node
/**
 * BusinessOS PostgreSQL Backup & Restore Utility
 *
 * Usage:
 *   node backup.mjs backup [--tenant <tenantId>] [--output <file>]
 *   node backup.mjs restore <file> [--tenant <tenantId>] [--clean]
 *   node backup.mjs list
 */

import { createPool } from "./pool-config.mjs";
import { mkdir, writeFile, readFile, readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createGzip, createGunzip } from "node:zlib";

const BACKUP_DIR = process.env.BUSINESSOS_BACKUP_DIR ?? resolve(process.cwd(), "backups");
const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://businessos:businessos@localhost:5432/businessos";

async function ensureBackupDir() {
  await mkdir(BACKUP_DIR, { recursive: true });
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function backup({ tenantId, outputFile }) {
  await ensureBackupDir();
  const pool = createPool({ connectionString: DATABASE_URL });
  const file = outputFile ?? resolve(BACKUP_DIR, `businessos-${tenantId ?? "all"}-${timestamp()}.sql.gz`);

  console.log(`Starting backup to ${file}...`);
  const start = Date.now();

  try {
    const client = await pool.connect();
    try {
      // Use pg_dump via COPY TO STDOUT for each table
      const tables = [
        "users", "sessions",
        "tenants", "catalog_items", "workbooks", "tenant_packages",
        "pricing_runs", "seo_audits", "search_console_imports",
        "seo_opportunities", "seo_experiments",
        "workflow_runs", "agent_plans", "tasks",
        "brain_records", "brain_skills",
        "semantic_documents",
        "plugin_installations",
        "credential_vault",
        "audit_log",
        "marketplace_sources",
        "pointai_playbooks",
        "plugin_registry_plugins", "plugin_registry_versions", "plugin_registry_rollouts",
        "review_queue", "operator_tenants",
        "schema_migrations"
      ];

      const writeStream = createWriteStream(file);
      const gzip = createGzip();
      await pipeline(writeStream, gzip, createWriteStream(file + ".tmp"));
      // Actually we'll write directly to gzip stream
      const gzipStream = createGzip();
      const finalStream = createWriteStream(file);
      await pipeline(createReadStream("/dev/null"), gzipStream, finalStream); // placeholder

      // Better approach: use pg_dump via child_process
      const { spawn } = await import("node:child_process");
      const pgDump = spawn("pg_dump", [
        "--no-owner",
        "--no-privileges",
        "--no-tablespaces",
        "--no-security-labels",
        "--column-inserts",
        "--data-only",
        ...tables.flatMap(t => ["--table", t]),
        DATABASE_URL
      ]);

      const gzipStream2 = createGzip();
      const outStream = createWriteStream(file);

      await pipeline(pgDump.stdout, gzipStream2, outStream);

      await new Promise((resolve, reject) => {
        pgDump.on("close", (code) => code === 0 ? resolve() : reject(new Error(`pg_dump exited with ${code}`)));
        pgDump.on("error", reject);
      });

      console.log(`Backup completed in ${Date.now() - start}ms: ${file}`);
      return file;
    } finally {
      client.release();
      await pool.end();
    }
  } catch (e) {
    console.error("Backup failed:", e);
    throw e;
  }
}

async function backupFull() {
  await ensureBackupDir();
  const file = resolve(BACKUP_DIR, `businessos-full-${timestamp()}.sql.gz`);
  console.log(`Starting full backup to ${file}...`);
  const start = Date.now();

  const { spawn } = await import("node:child_process");
  const pgDump = spawn("pg_dump", [
    "--no-owner",
    "--no-privileges",
    "--no-tablespaces",
    "--no-security-labels",
    "--format=custom",
    "--compress=9",
    DATABASE_URL
  ]);

  const outStream = createWriteStream(file);
  await pipeline(pgDump.stdout, outStream);

  await new Promise((resolve, reject) => {
    pgDump.on("close", (code) => code === 0 ? resolve() : reject(new Error(`pg_dump exited with ${code}`)));
    pgDump.on("error", reject);
  });

  console.log(`Full backup completed in ${Date.now() - start}ms: ${file}`);
  return file;
}

async function restore({ file, tenantId, clean }) {
  if (!file) throw new Error("Backup file required");

  console.log(`Restoring from ${file}...`);
  const start = Date.now();

  const isGzipped = file.endsWith(".gz");
  const isCustom = file.endsWith(".dump") || file.endsWith(".backup");

  const pool = createPool({ connectionString: DATABASE_URL });

  try {
    if (clean) {
      console.log("Cleaning database (dropping all tables)...");
      const client = await pool.connect();
      try {
        // Drop all tables in reverse dependency order
        await client.query(`
          DROP TABLE IF EXISTS
            workflow_runs, agent_plans, tasks,
            brain_records, brain_skills,
            semantic_documents,
            plugin_installations,
            credential_vault,
            audit_log,
            seo_experiments, seo_opportunities, search_console_imports, seo_audits, pricing_runs,
            tenant_packages, workbooks, catalog_items, tenants,
            tasks, agent_plans,
            pointai_playbooks,
            marketplace_sources, plugin_installations,
            plugin_registry_rollouts, plugin_registry_versions, plugin_registry_plugins,
            review_queue, operator_tenants,
            users, sessions
          CASCADE;
        `);
      } finally {
        client.release();
      }
    }

    let pgRestoreArgs = ["pg_restore"];
    if (isCustom) {
      pgRestoreArgs.push("--clean", "--if-exists", "--no-owner", "--no-privileges", "--dbname", DATABASE_URL, file);
    } else {
      // SQL file - use psql
      const { spawn } = await import("node:child_process");
      const input = isGzipped ? createReadStream(file).pipe(createGunzip()) : createReadStream(file);
      const psql = spawn("psql", ["-q", "-d", DATABASE_URL]);
      await pipeline(input, psql.stdin);
      await new Promise((resolve, reject) => {
        psql.on("close", code => code === 0 ? resolve() : reject(new Error(`psql exited with ${code}`)));
        psql.on("error", reject);
      });
      console.log(`Restore completed in ${Date.now() - start}ms`);
      return;
    }

    const { spawn } = await import("node:child_process");
    const pgRestore = spawn("pg_restore", pgRestoreArgs.slice(1));
    await new Promise((resolve, reject) => {
      pgRestore.on("close", code => code === 0 ? resolve() : reject(new Error(`pg_restore exited with ${code}`)));
      pgRestore.on("error", reject);
    });

    console.log(`Restore completed in ${Date.now() - start}ms`);
  } finally {
    await pool.end();
  }
}

async function listBackups() {
  await ensureBackupDir();
  const files = await readdir(BACKUP_DIR);
  const backups = [];
  for (const file of files) {
    const filepath = resolve(BACKUP_DIR, file);
    const stats = await stat(filepath);
    backups.push({ file, size: stats.size, modified: stats.mtime });
  }
  backups.sort((a, b) => b.modified - a.modified);
  console.table(backups.map(b => ({
    File: b.file,
    Size: `${(b.size / 1024 / 1024).toFixed(2)} MB`,
    Modified: b.modified.toISOString()
  })));
}

// CLI
const [,, command, ...args] = process.argv;
const opts = Object.fromEntries(args.map(a => a.split("=")).filter(a => a.length === 2).map(([k, v]) => [k.replace(/^--/, ""), v]));

switch (command) {
  case "backup":
  case "backup:full":
  case "restore":
    console.error("PostgreSQL backup and restore commands are disabled: the implementation has not been validated and tenant filtering is not supported. Use a separately verified PostgreSQL recovery procedure. Desktop backups use Settings in the desktop app.");
    process.exitCode = 1;
    break;
  case "list":
    listBackups().catch(e => { console.error(e); process.exit(1); });
    break;
  default:
    console.log(`
BusinessOS Backup/Restore Utility

Commands:
  backup, backup:full, restore                Disabled until recovery is validated
  list                                        List available backups

PostgreSQL recovery requires a separately verified procedure. Desktop backups are managed in the desktop app.
`);
    process.exit(1);
}
