import { randomUUID } from "node:crypto";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const pending = new Map();

export function writeJsonAtomically(file, value) {
  const target = resolve(file);
  const snapshot = JSON.stringify(value, null, 2);
  if (snapshot === undefined) throw new TypeError("JSON state must be serializable");
  // shortcut: serialization is process-local, use database transactions before sharing writers across processes.
  const write = (pending.get(target) ?? Promise.resolve()).catch(() => {}).then(async () => {
    await mkdir(dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    let handle;
    try {
      handle = await open(temporary, "wx", 0o600);
      await handle.writeFile(snapshot, "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(temporary, target);
    } finally {
      if (handle) await handle.close();
      await rm(temporary, { force: true });
    }
  });
  pending.set(target, write);
  const clear = () => { if (pending.get(target) === write) pending.delete(target); };
  write.then(clear, clear);
  return write;
}
