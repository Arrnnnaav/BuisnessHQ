import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

const source = resolve(import.meta.dirname, "../scripts/offline-pack");
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const exists = (path) => access(path).then(() => true, () => false);

// A small pack with a stand-in setup, installed into a temporary profile.
async function makePack(t, { setupCode = 0, realSetup } = {}) {
  const root = await mkdtemp(join(tmpdir(), "bos pack & test ")); // spaces and & appear in real folder names
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = join(root, "pack/files"); const appData = join(root, "Roaming");
  const model = Buffer.from("a small model"); const path = "text/maker/name/model.gguf";
  const setupName = realSetup ? "BusinessOS Setup.exe" : "setup.cmd";
  const setup = realSetup ? await readFile(realSetup) : Buffer.from(`@echo %1>"%~dp0setup-ran.txt"\r\n@exit ${setupCode}\r\n`);
  await mkdir(dirname(join(files, "models", path)), { recursive: true }); await mkdir(appData);
  await writeFile(join(files, "models", path), model); await writeFile(join(files, setupName), setup);
  await writeFile(join(files, "pack.json"), JSON.stringify({ version: "9.9.9", setup: { path: setupName, bytes: setup.length, sha256: sha256(setup) }, models: [{ path, bytes: model.length, sha256: sha256(model) }] }));
  await copyFile(join(source, "install.ps1"), join(files, "install.ps1"));
  await copyFile(join(source, "Install BusinessOS.cmd"), join(root, "pack/Install BusinessOS.cmd"));
  const run = () => spawnSync(`"${join(root, "pack/Install BusinessOS.cmd")}"`, { shell: true, encoding: "utf8", timeout: 180_000, env: { ...process.env, APPDATA: appData, BUSINESSOS_PACK_NO_PAUSE: "1" } });
  return { run, files, setup: join(files, "setup.cmd"), packed: join(files, "models", path), target: join(appData, "business-os/data/models", path) };
}

const options = { skip: process.platform !== "win32" && "Windows only" };

test("installs the app silently, copies the models, and can be run again", options, async (t) => {
  const pack = await makePack(t);
  const first = pack.run();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.equal((await readFile(join(pack.files, "setup-ran.txt"), "utf8")).trim(), "/S");
  assert.equal(await readFile(pack.target, "utf8"), "a small model");
  assert.equal(await exists(`${pack.target}.part`), false);
  const before = (await stat(pack.target)).ctimeMs;
  assert.equal(pack.run().status, 0);
  assert.equal((await stat(pack.target)).ctimeMs, before, "a good file is not copied again");
});

test("refuses a damaged model and never leaves it where the app would use it", options, async (t) => {
  const pack = await makePack(t);
  await writeFile(pack.packed, "a smaLl model");
  const result = pack.run();
  assert.equal(result.status, 1); assert.match(result.stdout, /damaged/);
  assert.equal(await exists(pack.target), false); assert.equal(await exists(`${pack.target}.part`), false);
});

test("does not run a changed setup file, and reports a failed setup", options, async (t) => {
  const changed = await makePack(t);
  await writeFile(changed.setup, "@exit 0");
  assert.equal(changed.run().status, 1); assert.equal(await exists(join(changed.files, "setup-ran.txt")), false);
  const failed = (await makePack(t, { setupCode: 5 })).run();
  assert.equal(failed.status, 1); assert.match(failed.stdout, /did not finish \(code 5\)/);
});

// Installs BusinessOS for the current Windows user, so it only runs on throwaway CI machines.
test("the real setup installs without questions", { skip: !(process.platform === "win32" && process.env.BUSINESSOS_TEST_REAL_INSTALL === "1") && "CI only" }, async (t) => {
  const { version } = JSON.parse(await readFile(resolve(source, "../../package.json"), "utf8"));
  const pack = await makePack(t, { realSetup: resolve(source, "../../dist-desktop", `BusinessOS Setup ${version}.exe`) });
  const result = pack.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(await readFile(pack.target, "utf8"), "a small model");
  const shortcut = join(process.env.APPDATA, "Microsoft/Windows/Start Menu/Programs/BusinessOS.lnk");
  assert.ok(await exists(shortcut), "install.ps1 opens the app through this shortcut");
  const target = spawnSync("powershell.exe", ["-NoProfile", "-Command", "(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK).TargetPath"], { encoding: "utf8", env: { ...process.env, LNK: resolve(shortcut) } }).stdout.trim();
  assert.ok(await exists(target), target); assert.ok(await exists(join(dirname(target), "resources/ai-engine/llama-server.exe")));
});
