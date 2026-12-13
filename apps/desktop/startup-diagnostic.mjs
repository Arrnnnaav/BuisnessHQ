import { join } from "node:path";
import { writeJsonAtomically } from "../../core/storage/atomic-json.mjs";

const codes = new Set(["DATA_IN_USE", "SERVER_EXITED", "SERVER_LAUNCH_FAILED", "STARTUP_TIMEOUT", "RESTORE_INTERRUPTED", "AUDIT_UNREADABLE", "AUTH_UNREADABLE"]);
export async function writeStartupDiagnostic(userData, error) {
  const code = codes.has(error?.diagnosticCode) ? error.diagnosticCode : "STARTUP_ERROR";
  const path = join(userData, "last-startup-diagnostic.json");
  await writeJsonAtomically(path, { formatVersion: 1, time: new Date().toISOString(), code });
  return { path, code };
}
