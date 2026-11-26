import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeJsonAtomically } from "../core/storage/atomic-json.mjs";
import { createJsonAdapter } from "../core/storage/json-adapter.mjs";

const root = await mkdtemp(join(tmpdir(), "businessos-atomic-"));
try {
  const target = join(root, "nested", "state.json");
  const value = { revision: 0 };
  const first = writeJsonAtomically(target, value);
  value.revision = 999;
  await first;
  assert.deepEqual(JSON.parse(await readFile(target, "utf8")), { revision: 0 }, "Save captures the requested snapshot");
  await Promise.all(Array.from({ length: 40 }, (_, revision) => writeJsonAtomically(target, { revision })));
  assert.equal(JSON.parse(await readFile(target, "utf8")).revision, 39);
  assert.deepEqual(await readdir(join(root, "nested")), ["state.json"]);
  if (process.platform !== "win32") assert.equal((await stat(target)).mode & 0o777, 0o600);
  assert.throws(() => writeJsonAtomically(target, undefined), /serializable/);
  const blocked = join(root, "directory.json");
  await mkdir(blocked);
  await assert.rejects(writeJsonAtomically(blocked, { revision: 1 }));
  assert.equal((await readdir(root)).some((file) => file.endsWith(".tmp")), false);
  await rm(blocked, { recursive: true });
  await writeJsonAtomically(blocked, { recovered: true });
  assert.equal(JSON.parse(await readFile(blocked, "utf8")).recovered, true, "A failed save does not poison subsequent saves");
  const adapter = createJsonAdapter();
  const store = adapter.createStore({ stateFile: target, deserialize: (state) => state, serialize: (state) => state });
  assert.equal((await store.load()).revision, 39);
  store.setState({ revision: 40 }); await store.save();
  assert.equal(JSON.parse(await readFile(target, "utf8")).revision, 40);
  const corrupt = join(root, "invalid.json");
  await writeFile(corrupt, "{broken");
  const invalid = adapter.createStore({ stateFile: corrupt, deserialize: (state) => state, serialize: (state) => state });
  await assert.rejects(invalid.load(), SyntaxError);
  assert.equal(await readFile(corrupt, "utf8"), "{broken");
  console.log("atomic JSON self-test passed (snapshots, overlapping saves, permissions, failure cleanup)");
} finally { await rm(root, { recursive: true, force: true }); }
