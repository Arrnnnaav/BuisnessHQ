import { createCipheriv, createDecipheriv, randomBytes, scrypt as derive } from "node:crypto";
import { promisify } from "node:util";
import { gzipSync, gunzipSync } from "node:zlib";
import { lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { acquireDataRootLock } from "./data-root-lock.mjs";

const scrypt = promisify(derive);
const MAGIC = Buffer.from("BOSBACK1");
const LIMIT = 192 * 1024 * 1024;
const MANIFEST_LIMIT = LIMIT * 2;
const ARCHIVE_LIMIT = MANIFEST_LIMIT + 1024 * 1024;
const inside = (root, path) => { const rel = relative(root, path); return rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel); };
async function resolvedDestination(path) {
  let parent = dirname(path);
  for (;;) {
    try { return resolve(await realpath(parent), relative(parent, path)); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      const next = dirname(parent);
      if (next === parent) throw error;
      parent = next;
    }
  }
}
const passwordBytes = (password) => {
  if (typeof password !== "string" || Buffer.byteLength(password) < 16 || Buffer.byteLength(password) > 1024) throw new Error("Backup password must contain 16 to 1024 bytes");
  return password;
};

export async function backupRuntime({ dataRoot, output, password }) {
  passwordBytes(password);
  const root = resolve(dataRoot); const target = resolve(output);
  if (target === root || inside(root, target)) throw new Error("Store backups outside the data directory");
  if (!(await lstat(root)).isDirectory()) throw new Error("Data root must be a real directory");
  const realRoot = await realpath(root);
  const checkTarget = async () => {
    const realTarget = await resolvedDestination(target);
    if (realTarget === realRoot || inside(realRoot, realTarget)) throw new Error("Store backups outside the data directory");
  };
  await checkTarget();
  const release = acquireDataRootLock(root);
  const files = []; let size = 0;
  const collect = async (folder) => {
    for (const name of await readdir(folder)) {
      // Downloaded open models (the voice model) are re-downloadable and far larger than
      // the backup limit, so they are not business data and stay out of backups.
      if (folder === root && (name === ".businessos.lock" || name === "models")) continue;
      const path = resolve(folder, name); const stat = await lstat(path);
      if (stat.isSymbolicLink()) throw new Error("Backup refuses symbolic links");
      if (stat.isDirectory()) { await collect(path); continue; }
      if (!stat.isFile()) throw new Error("Backup accepts regular files only");
      size += stat.size;
      if (size > LIMIT || files.length >= 10000) throw new Error("Backup exceeds 192 MiB or 10000 files");
      const bytes = await readFile(path); const after = await lstat(path);
      if (bytes.length !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ino !== stat.ino) throw new Error("Data changed during backup; stop all writers and retry");
      files.push({ path: relative(root, path).replaceAll("\\", "/"), data: bytes.toString("base64") });
    }
  };
  // shortcut: archive construction is in memory and requires stopped writers, use coordinated streaming snapshots for larger hosted workspaces.
  try { await collect(root); }
  finally { release(); }
  const salt = randomBytes(16); const iv = randomBytes(12);
  const key = await scrypt(password, salt, 32);
  const cipher = createCipheriv("aes-256-gcm", key, iv); cipher.setAAD(MAGIC);
  const manifest = Buffer.from(JSON.stringify({ version: 1, createdAt: new Date().toISOString(), files }));
  if (manifest.length > MANIFEST_LIMIT) throw new Error("Backup manifest exceeds the restore limit");
  const archive = gzipSync(manifest);
  if (archive.length + 52 > ARCHIVE_LIMIT) throw new Error("Backup archive exceeds the restore limit");
  const encrypted = Buffer.concat([cipher.update(archive), cipher.final()]);
  await mkdir(dirname(target), { recursive: true });
  await checkTarget();
  const handle = await open(target, "wx", 0o600);
  try { await handle.writeFile(Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), encrypted])); await handle.sync(); }
  catch (error) { await handle.close(); await rm(target, { force: true }); throw error; }
  await handle.close();
  return { files: files.length, bytes: size, output: target };
}

export async function restoreRuntime({ input, dataRoot, password }) {
  passwordBytes(password);
  const source = resolve(input); const target = resolve(dataRoot);
  const info = await lstat(source);
  if (!info.isFile() || info.size > ARCHIVE_LIMIT) throw new Error("Invalid or oversized backup file");
  const bytes = await readFile(source);
  if (bytes.length < 52 || !bytes.subarray(0, 8).equals(MAGIC)) throw new Error("Unsupported backup format");
  const key = await scrypt(password, bytes.subarray(8, 24), 32);
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(24, 36));
  decipher.setAAD(MAGIC); decipher.setAuthTag(bytes.subarray(36, 52));
  let archive;
  try { archive = JSON.parse(gunzipSync(Buffer.concat([decipher.update(bytes.subarray(52)), decipher.final()]), { maxOutputLength: MANIFEST_LIMIT }).toString("utf8")); }
  catch { throw new Error("Backup authentication or content validation failed"); }
  if (archive.version !== 1 || !Array.isArray(archive.files) || archive.files.length > 10000) throw new Error("Invalid backup manifest");
  const names = new Set(); let total = 0;
  for (const file of archive.files) {
    if (typeof file.path !== "string" || !file.path || file.path.split("/").some((part) => !part || part === "." || part === ".." || /[\\:<>"|?*]/.test(part) || /\p{Cc}/u.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part))) throw new Error("Unsafe backup path");
    const path = resolve(target, file.path);
    if (!inside(target, path) || names.has(file.path.toLowerCase())) throw new Error("Duplicate or escaping backup path");
    names.add(file.path.toLowerCase());
    if (typeof file.data !== "string" || file.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data) || Buffer.from(file.data, "base64").toString("base64") !== file.data) throw new Error("Invalid backup file encoding");
    total += Buffer.byteLength(file.data, "base64"); if (total > LIMIT) throw new Error("Backup content exceeds 192 MiB");
  }
  const taskFile = archive.files.find((file) => file.path.toLowerCase() === "tasks.json");
  const taskState = taskFile ? JSON.parse(Buffer.from(taskFile.data, "base64").toString("utf8")) : null;
  const syncVaultKeys = [];
  if (taskFile && !Array.isArray(taskState)) {
    if (!taskState || taskState.version !== 2 || !Array.isArray(taskState.tasks) || !Array.isArray(taskState.syncPairs)) throw new Error("Invalid task state in backup");
    for (const pair of taskState.syncPairs) {
      if (!pair || typeof pair.tenantId !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(pair.tenantId) || (pair.keyRef != null && !/^task_sync_[a-f0-9-]{36}$/.test(pair.keyRef))) throw new Error("Invalid task sync state in backup");
      if (pair.keyRef) syncVaultKeys.push(`${pair.tenantId}:${pair.keyRef}`);
    }
  }
  const customerFile = archive.files.find((file) => file.path.toLowerCase() === "customer-work.json");
  const customerState = customerFile ? JSON.parse(Buffer.from(customerFile.data, "base64").toString("utf8")) : null;
  if (customerFile && !Array.isArray(customerState)) {
    if (!customerState || customerState.version !== 2 || !Array.isArray(customerState.records) || !Array.isArray(customerState.syncPairs)) throw new Error("Invalid customer work state in backup");
    for (const pair of customerState.syncPairs) {
      if (!pair || typeof pair.tenantId !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(pair.tenantId) || (pair.keyRef != null && !/^customer_sync_[a-f0-9-]{36}$/.test(pair.keyRef))) throw new Error("Invalid customer sync state in backup");
      if (pair.keyRef) syncVaultKeys.push(`${pair.tenantId}:${pair.keyRef}`);
    }
  }
  // Build outside the live data path so a failed restore cannot expose or delete a running workspace.
  await mkdir(dirname(target), { recursive: true });
  try { await lstat(target); throw Object.assign(new Error("Restore destination already exists"), { code: "EEXIST" }); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const staging = await mkdtemp(join(dirname(target), `.${basename(target)}-restore-`));
  let syncPairsCleared = 0;
  try {
    for (const file of archive.files) {
      const path = resolve(staging, file.path); await mkdir(dirname(path), { recursive: true });
      let content = Buffer.from(file.data, "base64");
      if (file.path.toLowerCase() === "auth.json") { const state = JSON.parse(content.toString("utf8")); state.sessions = []; content = Buffer.from(JSON.stringify(state, null, 2)); }
      if (file.path.toLowerCase() === "tenants.json") {
        const state = JSON.parse(content.toString("utf8"));
        if (!Array.isArray(state.tenants) || state.tenants.some((tenant) => !tenant || typeof tenant.profile !== "object" || !tenant.profile || Array.isArray(tenant.profile))) throw new Error("Invalid tenant state in backup");
        for (const tenant of state.tenants) tenant.profile.externalWritesEnabled = false;
        content = Buffer.from(JSON.stringify(state, null, 2));
      }
      if (file.path.toLowerCase() === "tasks.json") {
        const state = taskState;
        if (!Array.isArray(state)) {
          if (!state || state.version !== 2 || !Array.isArray(state.tasks) || !Array.isArray(state.syncPairs)) throw new Error("Invalid task state in backup");
          syncPairsCleared += state.syncPairs.length;
          // Old counters and baselines must never authorize replay after restore.
          content = Buffer.from(JSON.stringify(state.tasks, null, 2));
        }
      }
      if (file.path.toLowerCase() === "customer-work.json") {
        const state = customerState;
        if (!Array.isArray(state)) {
          if (!state || state.version !== 2 || !Array.isArray(state.records) || !Array.isArray(state.syncPairs)) throw new Error("Invalid customer work state in backup");
          syncPairsCleared += state.syncPairs.length;
          // A restored device must not reuse another device's pairing and replay state.
          content = Buffer.from(JSON.stringify(state.records, null, 2));
        }
      }
      if (file.path.toLowerCase() === "vault.json" && syncVaultKeys.length) {
        const state = JSON.parse(content.toString("utf8"));
        if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("Invalid vault state in backup");
        for (const key of syncVaultKeys) delete state[key];
        content = Buffer.from(JSON.stringify(state, null, 2));
      }
      await writeFile(path, content, { flag: "wx", mode: 0o600 });
    }
    // shortcut: Node rename cannot request no-replace; a concurrently created empty target may be replaced on Unix.
    await rename(staging, target);
  } catch (error) { await rm(staging, { recursive: true, force: true }); throw error; }
  return { files: archive.files.length, bytes: total, dataRoot: target, sessionsRevoked: true, externalWritesDisabled: true, syncPairsCleared };
}
