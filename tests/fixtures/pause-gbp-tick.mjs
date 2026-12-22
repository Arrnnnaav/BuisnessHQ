// Test-only: run a controlled background tick without contacting a provider.
import { appendFile, access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.BUSINESSOS_DATA_ROOT;
const { GbpAutoPost } = await import(pathToFileURL(join(process.env.BUSINESSOS_TEST_APP_ROOT, "core/gbp/auto-post.mjs")).href);
const exists = (path) => access(path).then(() => true, () => false);
GbpAutoPost.prototype.tick = async function (ownerId) {
  if (this.inflight.has(ownerId)) return this.inflight.get(ownerId);
  const work = (async () => {
    await appendFile(join(root, "background-starts"), "start\n");
    await writeFile(join(root, "background-paused"), "paused");
    while (!await exists(join(root, "release-background"))) await new Promise((done) => setTimeout(done, 10));
    await writeFile(join(root, "background-complete"), "saved");
  })().finally(() => this.inflight.delete(ownerId));
  this.inflight.set(ownerId, work);
  return work;
};
const originalInterval = globalThis.setInterval;
globalThis.setInterval = (callback, delay, ...args) => originalInterval(callback, delay === 15 * 60_000 ? 25 : delay, ...args);
