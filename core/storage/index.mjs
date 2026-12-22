import { createJsonAdapter } from "./json-adapter.mjs";

const STORAGE_MODE = process.env.BUSINESSOS_STORAGE ?? "json";

export function createStorageFactory({ mode = STORAGE_MODE } = {}) {
  // The live services still use JSON stores; do not silently promise database durability.
  if (mode !== "json") throw new Error(`Unsupported runtime storage mode '${mode}': PostgreSQL migration is incomplete. Use BUSINESSOS_STORAGE=json.`);
  return createJsonAdapter();
}

export { STORAGE_MODE };
