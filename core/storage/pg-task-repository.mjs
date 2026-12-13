const STATUSES = new Set(["open", "done", "dismissed"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const taskOf = (row) => ({
  id: row.id, tenantId: row.tenant_id, title: row.title, detail: row.detail ?? "",
  dueAt: row.due_at?.toISOString() ?? null, status: row.status,
  source: row.source, pluginId: row.plugin_id,
  createdAt: row.created_at.toISOString(), completedAt: row.completed_at?.toISOString() ?? null,
});

export class PgTaskRepository {
  constructor({ pool } = {}) { if (!pool?.connect) throw new Error("A PostgreSQL pool is required"); this.pool = pool; }

  async #forTenant(tenantId, operation) {
    // The request boundary must supply tenantId from authenticated identity, never request input.
    if (!UUID.test(tenantId ?? "")) throw new Error("A valid tenant identifier is required");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL ROLE businessos_app");
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { client.release(); }
  }

  async create(tenantId, { title, detail = "", dueAt = null, source = "owner", pluginId = null } = {}) {
    const trimmed = String(title ?? "").trim();
    if (!trimmed) throw new Error("A task needs a title");
    return this.#forTenant(tenantId, async (client) => taskOf((await client.query(
      `INSERT INTO tasks (tenant_id, title, detail, due_at, source, plugin_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [tenantId, trimmed, detail, dueAt, source, pluginId],
    )).rows[0]));
  }

  async list(tenantId, { status } = {}) {
    if (status !== undefined && !STATUSES.has(status)) throw new Error("Unknown task status");
    return this.#forTenant(tenantId, async (client) => (await client.query(
      `SELECT * FROM tasks WHERE tenant_id = $1 AND ($2::text IS NULL OR status = $2)
       ORDER BY due_at ASC NULLS LAST, created_at ASC, id ASC`,
      [tenantId, status ?? null],
    )).rows.map(taskOf));
  }

  async setStatus(tenantId, id, status) {
    if (!STATUSES.has(status)) throw new Error(`Unknown task status: ${status}`);
    return this.#forTenant(tenantId, async (client) => {
      const row = (await client.query(
        `UPDATE tasks SET status = $3, completed_at = CASE WHEN $3 = 'done' THEN NOW() ELSE NULL END
         WHERE tenant_id = $1 AND id = $2 RETURNING *`,
        [tenantId, id, status],
      )).rows[0];
      if (!row) throw new Error("Task not found");
      return taskOf(row);
    });
  }

  async remove(tenantId, id) {
    return this.#forTenant(tenantId, async (client) => {
      if (!(await client.query("DELETE FROM tasks WHERE tenant_id = $1 AND id = $2", [tenantId, id])).rowCount) throw new Error("Task not found");
      return { id };
    });
  }

  async dueCount(tenantId) {
    return this.#forTenant(tenantId, async (client) => Number((await client.query(
      "SELECT count(*) AS count FROM tasks WHERE tenant_id = $1 AND status = 'open' AND due_at <= NOW()",
      [tenantId],
    )).rows[0].count));
  }
}
