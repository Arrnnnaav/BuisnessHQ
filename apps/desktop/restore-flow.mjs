import { randomUUID } from "node:crypto";
import { lstat, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { AuthService } from "../../core/auth/auth-service.mjs";
import { restoreRuntime } from "../../core/storage/runtime-backup.mjs";

export async function prepareDesktopRestore({ input, dataRoot, password }) {
  const result = await restoreRuntime({ input, dataRoot, password });
  try {
    const accountFile = join(dataRoot, "auth.json");
    if (!(await lstat(accountFile)).isFile()) throw new Error("Missing account file");
    const auth = new AuthService({ stateFile: accountFile });
    await auth.load();
    if (![...auth.users.values()].some((user) => /^\S+@\S+\.\S+$/.test(user.email) && /^[a-f0-9]{32}$/i.test(user.salt) && /^[a-f0-9]{128}$/i.test(user.passwordHash))) throw new Error("No valid owner account record");
  } catch (error) {
    throw new Error("This backup does not contain a usable owner account. Your current workspace was not changed.", { cause: error });
  }
  return result;
}

// A crash between the two renames must not turn an existing workspace into a
// seemingly new one. Preserve every candidate for manual recovery.
export async function guardInterruptedRestore(dataRoot) {
  const root = resolve(dataRoot);
  try { await lstat(root); return; }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  let entries;
  try { entries = await readdir(dirname(root)); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  const prefix = `.${basename(root)}-before-restore-`;
  if (entries.some((name) => name.startsWith(prefix))) {
    const error = new Error("A previous restore was interrupted and the workspace needs recovery. Do not delete or move the BusinessOS data folders. Contact support before reopening BusinessOS.");
    error.diagnosticCode = "RESTORE_INTERRUPTED";
    throw error;
  }
}

export async function restoreAndRestart({ dataRoot, prepare, stop, restart }) {
  const root = resolve(dataRoot);
  const parent = dirname(root);
  const id = randomUUID();
  const staged = join(parent, `.${basename(root)}-incoming-${id}`);
  const previous = join(parent, `.${basename(root)}-before-restore-${id}`);
  let prepared;
  try { prepared = await prepare(staged); }
  catch (error) { await rm(staged, { recursive: true, force: true }); throw error; }

  let stopped = false;
  let movedPrevious = false;
  let placedRestored = false;
  try {
    await stop(); stopped = true;
    await rename(root, previous); movedPrevious = true;
    await rename(staged, root); placedRestored = true;
    await restart();
    return { ...prepared, dataRoot: root, previousDataRoot: previous };
  } catch (error) {
    try {
      if (placedRestored) { await stop(); await rename(root, staged); }
      if (movedPrevious) await rename(previous, root);
      if (stopped) await restart();
      await rm(staged, { recursive: true, force: true });
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], "Restore failed and automatic rollback could not finish. Do not move or delete either data directory; contact support.");
    }
    throw error;
  }
}
