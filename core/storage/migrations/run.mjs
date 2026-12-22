import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const migrationsRoot = fileURLToPath(new URL("./", import.meta.url));
const TRACKING = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  description TEXT, checksum CHAR(64) NOT NULL, execution_time_ms INTEGER
)`;
const createPool = (options) => new pg.Pool({ connectionString: options.connectionString ?? process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 10000 });
async function migrationFiles(directory) {
  const names = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
  const versions = new Set();
  return Promise.all(names.map(async (name) => {
    const version = name.split("-")[0];
    if (!/^\d+$/.test(version) || versions.has(version)) throw new Error(`Invalid or duplicate migration version: ${name}`);
    versions.add(version);
    const sql = await readFile(resolve(directory, name), "utf8");
    return { name, version, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  }));
}
async function ensureTracking(client) {
  await client.query(TRACKING);
  await client.query("ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum CHAR(64), ADD COLUMN IF NOT EXISTS execution_time_ms INTEGER");
}

export async function runMigrations(options = {}) {
  const files = await migrationFiles(options.migrationsDir ?? migrationsRoot);
  if (!options.pool && !options.connectionString && !process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for migrations");
  const pool = options.pool ?? createPool(options); let client, locked = false, discard = false;
  try {
    client = await pool.connect();
    const lock = await client.query("SELECT pg_try_advisory_lock(123456789) AS acquired");
    if (!lock.rows[0].acquired) throw new Error("Another migration is already running");
    locked = true;
    await ensureTracking(client);
    const applied = new Map((await client.query("SELECT version, checksum FROM schema_migrations")).rows.map((row) => [row.version, row.checksum]));
    const results = [];
    for (const file of files) {
      if (applied.has(file.version)) {
        if (applied.get(file.version) !== file.checksum) throw new Error(`Migration ${file.version} checksum mismatch; review the existing database and original migration before continuing`);
        results.push({ name: file.name, status: "skipped" }); continue;
      }
      const started = Date.now(); await client.query("BEGIN");
      try {
        // Record in the same transaction so a failed schema change leaves no completion marker.
        await client.query("INSERT INTO schema_migrations (version, description, checksum, execution_time_ms) VALUES ($1, $2, $3, 0)", [file.version, `Applied ${file.name}`, file.checksum]);
        await client.query(file.sql);
        await client.query("UPDATE schema_migrations SET execution_time_ms = $2 WHERE version = $1", [file.version, Date.now() - started]);
        await client.query("COMMIT");
        results.push({ name: file.name, status: "applied" });
      } catch (error) { try { await client.query("ROLLBACK"); } catch { discard = true; } throw error; }
    }
    return results;
  } finally {
    if (locked) { try { await client.query("SELECT pg_advisory_unlock(123456789)"); } catch { discard = true; } }
    client?.release(discard);
    if (!options.pool) await pool.end();
  }
}

export async function status(options = {}) {
  const files = await migrationFiles(options.migrationsDir ?? migrationsRoot);
  if (!options.pool && !options.connectionString && !process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for migration status");
  const pool = options.pool ?? createPool(options);
  try {
    const exists = await pool.query("SELECT to_regclass('public.schema_migrations') AS tracking");
    let rows = [];
    if (exists.rows[0].tracking) rows = (await pool.query("SELECT version, applied_at FROM schema_migrations ORDER BY version")).rows;
    return files.map((file) => ({ name: file.name, version: file.version, appliedAt: rows.find((row) => row.version === file.version)?.applied_at ?? null }));
  } finally { if (!options.pool) await pool.end(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2] ?? "apply";
  if (!["apply", "status"].includes(command)) { console.error("Use apply or status"); process.exitCode = 1; }
  else (command === "status" ? status() : runMigrations()).then((results) => {
    for (const result of results) console.log(`${result.name}: ${result.status ?? (result.appliedAt ? "applied" : "pending")}`);
  }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}
