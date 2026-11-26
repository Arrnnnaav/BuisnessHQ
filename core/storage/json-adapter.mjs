import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { writeJsonAtomically } from "./atomic-json.mjs";

/**
 * Generic JSON file-backed store adapter.
 * Extracts the common load/save/atomic-write pattern used by all stores.
 */
export function createJsonAdapter() {
  return {
    name: "json",

    /**
     * Create a new store instance with JSON persistence.
     * @param {Object} options
     * @param {string} options.stateFile - Path to the JSON state file
     * @param {Function} options.deserialize - Function to convert raw JSON to in-memory structure (Map, etc.)
     * @param {Function} options.serialize - Function to convert in-memory structure to JSON-serializable
     * @param {Object} options.initialState - Initial state if file doesn't exist
     */
    createStore({ stateFile, deserialize, serialize, initialState = null }) {
      if (!stateFile) {
        // In-memory only store (for tests or stateless services)
        let memory = initialState;
        return {
          async load() { return memory ?? (await deserialize({})); },
          async save() {},
          getState: () => memory,
          setState: (s) => { memory = s; },
        };
      }

      let cache = null;
      let loaded = false;

      async function ensureLoaded() {
        if (loaded) return;
        await mkdir(dirname(stateFile), { recursive: true });
        try {
          const raw = JSON.parse(await readFile(stateFile, "utf8"));
          cache = await deserialize(raw);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          cache = initialState ? structuredClone(initialState) : await deserialize({});
          await persist();
        }
        loaded = true;
      }

      async function persist() {
        await writeJsonAtomically(stateFile, await serialize(cache));
      }

      return {
        async load() {
          await ensureLoaded();
          return cache;
        },
        async save() {
          await ensureLoaded();
          await persist();
        },
        getState: () => cache,
        setState: (s) => { cache = s; },
      };
    },

    /**
     * Create a per-tenant store (sharded by tenantId).
     * @param {Object} options
     * @param {string} options.dataRoot - Root directory for tenant data
     * @param {string} options.fileName - Base filename (e.g., "company-brain.json")
     * @param {Function} options.createTenantStore - Factory that creates a store for a tenant
     */
    createTenantRegistry({ dataRoot, fileName, createTenantStore }) {
      const indexes = new Map();

      return {
        async get(tenantId) {
          if (!/^[a-zA-Z0-9-]+$/.test(tenantId)) throw new Error("Invalid tenant identifier");
          if (!indexes.has(tenantId)) {
            const stateFile = resolve(dataRoot, tenantId, fileName);
            const store = createTenantStore({ stateFile });
            await store.load();
            indexes.set(tenantId, store);
          }
          return indexes.get(tenantId);
        },
        async saveAll() {
          for (const store of indexes.values()) {
            await store.save();
          }
        },
      };
    },
  };
}
