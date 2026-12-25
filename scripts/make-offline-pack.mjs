// Puts the built installer, the AI models and a double-click install file in one folder,
// for computers without internet. Run after `npm run build:desktop`.
// Usage: node scripts/make-offline-pack.mjs [output folder]
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { SEARCH_MODEL, TEXT_MODEL, VOICE_MODEL } from "../core/ai/built-in-ai.mjs";
import { ModelStore } from "../core/ai/model-store.mjs";

const root = resolve(import.meta.dirname, "..");
const build = JSON.parse(await readFile(join(root, "dist-desktop/desktop-build.json"), "utf8"));
const out = resolve(process.argv[2] ?? join(root, "dist-desktop", `BusinessOS ${build.version} Complete`));
const files = join(out, "files");
const sha256 = async (path) => { const hash = createHash("sha256"); for await (const chunk of createReadStream(path)) hash.update(chunk); return hash.digest("hex"); };

const setup = `BusinessOS Setup ${build.version}.exe`;
await mkdir(files, { recursive: true });
await copyFile(join(root, "dist-desktop", setup), join(files, setup));
if (await sha256(join(files, setup)) !== build.installerSha256) throw new Error("The installer does not match desktop-build.json. Run npm run build:desktop again.");

const models = [];
for (const [name, model] of Object.entries({ text: TEXT_MODEL, search: SEARCH_MODEL, voice: VOICE_MODEL })) {
  console.log(`Getting ${model.name}`);
  await new ModelStore({ root: join(files, "models", name), model }).pull(); // same folders as the app's own data
  for (const [file, bytes, expected] of model.files) {
    const path = [name, model.id, file].join("/");
    // pull() keeps an existing file by size alone, so check what is really going into the pack.
    if (await sha256(join(files, "models", path)) !== expected) throw new Error(`${path} is damaged. Delete it and run this again.`);
    models.push({ path, bytes, sha256: expected });
  }
}

await writeFile(join(files, "pack.json"), `${JSON.stringify({ version: build.version, setup: { path: setup, bytes: (await stat(join(files, setup))).size, sha256: build.installerSha256 }, models }, null, 2)}\n`);
const source = join(root, "scripts/offline-pack");
for (const [name, dir] of [["Install BusinessOS.cmd", out], ["READ ME FIRST.txt", out], ["install.ps1", files]]) {
  await writeFile(join(dir, name), (await readFile(join(source, name), "utf8")).replace(/\r?\n/g, "\r\n"));
}
console.log(`Offline pack ready: ${out}`);
