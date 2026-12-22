import pg from "pg";

const { Pool } = pg;

/**
 * PostgreSQL connection pool configuration for BusinessOS
 * Production-ready settings with proper timeouts, retries, and monitoring
 */

export function createPool(config = {}) {
  const connectionString = config.connectionString ?? process.env.DATABASE_URL ?? "postgres://businessos:businessos@localhost:5432/businessos";

  const pool = new Pool({
    connectionString,
    max: config.max ?? Number(process.env.PG_POOL_MAX ?? 20),
    min: config.min ?? Number(process.env.PG_POOL_MIN ?? 2),
    idleTimeoutMillis: config.idleTimeout ?? Number(process.env.PG_IDLE_TIMEOUT ?? 30000),
    connectionTimeoutMillis: config.connectionTimeout ?? Number(process.env.PG_CONN_TIMEOUT ?? 5000),
    maxUses: config.maxUses ?? 7500, // Recycle connections after N uses
    allowExitOnIdle: true,
    ssl: config.ssl ?? (process.env.PG_SSL === "true" ? { rejectUnauthorized: false } : false),
    application_name: config.appName ?? "businessos",
  });

  // Event handlers for monitoring
  pool.on("error", (err, client) => {
    console.error("Unexpected PG pool error:", err);
  });

  pool.on("connect", (client) => {
    // Set session-level settings on each new connection
    client.query(`
      SET statement_timeout = '${config.statementTimeout ?? "30s"}';
      SET lock_timeout = '${config.lockTimeout ?? "10s"}';
      SET idle_in_transaction_session_timeout = '${config.idleTxTimeout ?? "60s"}';
      SET default_transaction_isolation = 'read committed';
    `).catch(() => {}); // Ignore errors during setup
  });

  // Health check query
  pool.healthCheck = async () => {
    const client = await pool.connect();
    try {
      await client.query("SELECT 1");
      return { healthy: true };
    } catch (e) {
      return { healthy: false, error: e.message };
    } finally {
      client.release();
    }
  };

  // Get pool stats
  pool.getStats = () => ({
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
  });

  // Graceful shutdown
  pool.gracefulShutdown = async () => {
    console.log("Shutting down PG pool...");
    await pool.end();
    console.log("PG pool shut down complete");
  };

  return pool;
}

/**
 * Create a transaction wrapper with automatic retry on serialization failures
 */
export async function withTransaction(pool, callback, { retries = 3, isolationLevel = "read committed" } = {}) {
  const client = await pool.connect();
  try {
    await client.query(`SET TRANSACTION ISOLATION LEVEL ${isolationLevel.toUpperCase()}`);
    await client.query("BEGIN");
    try {
      const result = await callback(client);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK");
      // Retry on serialization failure
      if (e.code === "40001" && retries > 0) {
        console.log(`Serialization failure, retrying... (${retries} left)`);
        return withTransaction(pool, callback, { retries: retries - 1, isolationLevel });
      }
      throw e;
    }
  } finally {
    client.release();
  }
}

/**
 * Execute a query with automatic retry on transient failures
 */
export async function withRetry(pool, query, params = [], { retries = 3 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await pool.query(query, params);
    } catch (e) {
      const isTransient = ["40001", "53300", "57P01", "57P02", "57P03", "08006", "08001"].includes(e.code);
      if (attempt < retries && isTransient) {
        const delay = Math.min(100 * Math.pow(2, attempt), 5000);
        console.warn(`Transient PG error (${e.code}), retrying in ${delay}ms...`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      throw e;
    }
  }
}

export { Pool };
