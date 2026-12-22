/**
 * PostgreSQL adapter - Phase P1 implementation skeleton.
 * Implements the same interface as the JSON adapter but backed by PostgreSQL.
 *
 * This is a scaffold for P1. The full implementation requires:
 * - pg dependency
 * - Connection pooling
 * - Schema migrations
 * - Transaction support
 * - Row-level security
 */
export function createPgAdapter() {
  // Lazy-load pg to avoid dependency in JSON mode
  let pg = null;
  let pool = null;

  async function getPool() {
    if (pool) return pool;
    if (!pg) pg = await import("pg");
    const { Pool } = pg;
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.PG_POOL_MAX ?? 10),
      idleTimeoutMillis: 30000,
      ssl: process.env.PG_SSL === "true" ? { rejectUnauthorized: false } : false,
    });
    pool.on("error", (err) => console.error("Unexpected PG pool error:", err));
    return pool;
  }

  return {
    name: "postgres",

    async createStore({ tableName, schema, tenantColumn = "tenant_id" }) {
      const p = await getPool();

      // Ensure table exists (migrations run separately in P1)
      await this.ensureSchema(p, tableName, schema);

      return {
        async load() {
          // Load all records (for in-memory Map initialization)
          const result = await p.query(`SELECT * FROM ${tableName}`);
          return result.rows;
        },

        async save() {
          // No-op: writes go directly to DB via individual methods
        },

        async findAll({ tenantId, filter = {} } = {}) {
          let sql = `SELECT * FROM ${tableName} WHERE 1=1`;
          const params = [];
          let paramIndex = 1;

          if (tenantId) {
            sql += ` AND ${tenantColumn} = $${paramIndex++}`;
            params.push(tenantId);
          }

          for (const [key, value] of Object.entries(filter)) {
            sql += ` AND ${key} = $${paramIndex++}`;
            params.push(value);
          }

          const result = await p.query(sql, params);
          return result.rows;
        },

        async findById(id, { tenantId } = {}) {
          const params = [id];
          let sql = `SELECT * FROM ${tableName} WHERE id = $1`;
          if (tenantId) {
            sql += ` AND ${tenantColumn} = $2`;
            params.push(tenantId);
          }
          const result = await p.query(sql, params);
          return result.rows[0] ?? null;
        },

        async insert(record, { tenantId, returning = "*" } = {}) {
          const columns = Object.keys(record);
          const values = Object.values(record);
          const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
          const sql = `INSERT INTO ${tableName} (${columns.join(", ")}) VALUES (${placeholders}) RETURNING ${returning}`;
          const result = await p.query(sql, values);
          return result.rows[0];
        },

        async update(id, changes, { tenantId } = {}) {
          const columns = Object.keys(changes);
          const values = Object.values(changes);
          const setClause = columns.map((col, i) => `${col} = $${i + 1}`).join(", ");
          const params = [...values, id];
          let sql = `UPDATE ${tableName} SET ${setClause} WHERE id = $${params.length}`;
          if (tenantId) {
            sql += ` AND ${tenantColumn} = $${params.length + 1}`;
            params.push(tenantId);
          }
          sql += " RETURNING *";
          const result = await p.query(sql, params);
          return result.rows[0] ?? null;
        },

        async upsert(record, { conflictColumns, tenantId } = {}) {
          // PostgreSQL UPSERT (ON CONFLICT)
          const columns = Object.keys(record);
          const values = Object.values(record);
          const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
          const updateClause = columns.filter(c => !conflictColumns?.includes(c)).map((col, i) => `${col} = $${values.length + i + 1}`).join(", ");
          const updateValues = columns.filter(c => !conflictColumns?.includes(c)).map(c => record[c]);

          let sql = `INSERT INTO ${tableName} (${columns.join(", ")}) VALUES (${placeholders})`;
          if (conflictColumns?.length) {
            sql += ` ON CONFLICT (${conflictColumns.join(", ")}) DO UPDATE SET ${updateClause} RETURNING *`;
          } else {
            sql += ` RETURNING *`;
          }
          const params = [...values, ...updateValues];
          if (tenantId) {
            sql = sql.replace("RETURNING *", `AND ${tenantColumn} = $${params.length + 1} RETURNING *`);
            params.push(tenantId);
          }
          const result = await p.query(sql, params);
          return result.rows[0];
        },

        async delete(id, { tenantId } = {}) {
          const params = [id];
          let sql = `DELETE FROM ${tableName} WHERE id = $1`;
          if (tenantId) {
            sql += ` AND ${tenantColumn} = $2`;
            params.push(tenantId);
          }
          const result = await p.query(sql, params);
          return result.rowCount > 0;
        },

        async transaction(callback) {
          const client = await p.connect();
          try {
            await client.query("BEGIN");
            const result = await callback(client);
            await client.query("COMMIT");
            return result;
          } catch (error) {
            await client.query("ROLLBACK");
            throw error;
          } finally {
            client.release();
          }
        },

        async selectForUpdate(query, params = [], { tenantId } = {}) {
          // For approval decisions - SELECT ... FOR UPDATE
          let sql = query;
          const queryParams = [...params];
          if (tenantId) {
            sql += ` AND ${tenantColumn} = $${queryParams.length + 1} FOR UPDATE`;
            queryParams.push(tenantId);
          } else {
            sql += " FOR UPDATE";
          }
          const result = await p.query(sql, queryParams);
          return result.rows;
        },
      };
    },

    createTenantRegistry({ dataRoot, fileName, createTenantStore }) {
      // In Postgres mode, tenant registry uses the same tables with tenant_id column
      // This is a no-op adapter - tenant stores are created directly via createStore
      return {
        async get(tenantId) {
          // Return a store that operates on the tenant's data
          return createTenantStore({ tenantId });
        },
        async saveAll() {},
      };
    },

    async ensureSchema(pool, tableName, schema) {
      // Placeholder - real implementation in P1 migrations
      // Creates tables, indexes, constraints based on schema definition
    },

    async close() {
      if (pool) {
        await pool.end();
        pool = null;
      }
    },
  };
}
