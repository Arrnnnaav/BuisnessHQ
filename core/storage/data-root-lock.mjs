import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export function acquireDataRootLock(dataRoot) {
  const root = resolve(dataRoot);
  mkdirSync(root, { recursive: true });
  const file = resolve(root, ".businessos.lock");
  const recovery = resolve(root, ".businessos.lock-recovery");
  const recoveryOwner = resolve(recovery, "owner");
  const token = `${process.pid}:${randomUUID()}`;
  let handle;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      mkdirSync(recovery, { mode: 0o700 });
      const ownerHandle = openSync(recoveryOwner, "wx", 0o600);
      try { writeFileSync(ownerHandle, token); } finally { closeSync(ownerHandle); }
      break;
    } catch (error) {
      if (error.code !== "EEXIST" || attempt) throw error;
      let owner;
      try { owner = readFileSync(recoveryOwner, "utf8"); }
      catch (readError) { if (readError.code !== "ENOENT") throw readError; }
      if (owner) {
        const pid = Number(owner.match(/^(\d+):[a-f0-9-]+$/)?.[1]);
        if (!Number.isSafeInteger(pid) || pid < 1) {
          if (Date.now() - statSync(recovery).mtimeMs < 60_000) throw new Error(`BusinessOS data directory lock is being checked: ${root}. Retry shortly.`);
        } else {
          try { process.kill(pid, 0); throw new Error(`BusinessOS data directory lock is being checked: ${root}. Retry shortly.`); }
          catch (probe) { if (probe.code !== "ESRCH") throw probe; }
        }
        if (readFileSync(recoveryOwner, "utf8") !== owner) throw new Error("BusinessOS recovery lock changed during recovery");
        unlinkSync(recoveryOwner);
      } else if (Date.now() - statSync(recovery).mtimeMs < 60_000) {
        throw new Error(`BusinessOS data directory lock is being checked: ${root}. Retry shortly.`);
      }
      rmdirSync(recovery);
    }
  }
  try {
    try { handle = openSync(file, "wx", 0o600); }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      const owner = readFileSync(file, "utf8");
      const pid = Number(owner.match(/^(\d+):[a-f0-9-]+$/)?.[1]);
      let active = true;
      if (Number.isSafeInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); }
        catch (probe) { if (probe.code === "ESRCH") active = false; }
      }
      if (active) throw new Error(`BusinessOS data directory is already in use: ${root} (process ${pid || "unknown"}).`);
      if (readFileSync(file, "utf8") !== owner) throw new Error("BusinessOS data directory lock changed during recovery");
      unlinkSync(file);
      handle = openSync(file, "wx", 0o600);
    }
    writeFileSync(handle, token);
    closeSync(handle);
    handle = undefined;
  } catch (error) {
    if (handle !== undefined) { closeSync(handle); unlinkSync(file); }
    throw error;
  } finally {
    if (readFileSync(recoveryOwner, "utf8") === token) {
      unlinkSync(recoveryOwner);
      rmdirSync(recovery);
    }
  }

  const release = () => {
    process.off("exit", release);
    try { if (readFileSync(file, "utf8") === token) unlinkSync(file); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  };
  process.once("exit", release);
  return release;
}
