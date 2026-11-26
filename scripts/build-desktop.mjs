import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { desktopGitState, desktopInputDigest } from "./desktop-build-inputs.mjs";

const root = resolve(".");
const version = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version;
const run = (script, args, cwd = root) => new Promise((resolveRun, reject) => {
  const child = spawn(process.execPath, [resolve(root, script), ...args], { cwd, stdio: "inherit" });
  child.once("error", reject);
  child.once("exit", (code) => code === 0 ? resolveRun() : reject(new Error(`${script} exited ${code}`)));
});
const hashFile = async (path) => {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
};

const sourcesBeforeBuild = desktopInputDigest(root, { includeGenerated: false });
const gitBeforeBuild = desktopGitState(root);
await run("node_modules/vite/bin/vite.js", ["build"], resolve(root, "apps/dashboard"));
const sourcesAfterBuild = desktopInputDigest(root, { includeGenerated: false });
if (sourcesBeforeBuild.sha256 !== sourcesAfterBuild.sha256) throw new Error("Desktop release inputs changed during dashboard build; rebuild from a stable checkout");
const before = desktopInputDigest(root);
await run("node_modules/electron-builder/cli.js", ["--win"]);
const after = desktopInputDigest(root);
if (before.sha256 !== after.sha256) throw new Error("Desktop release inputs changed during packaging; rebuild from a stable checkout");
const gitAfterBuild = desktopGitState(root);
if (JSON.stringify(gitBeforeBuild) !== JSON.stringify(gitAfterBuild)) throw new Error("Git source state changed during packaging; rebuild from a stable checkout");
const output = resolve(root, "dist-desktop");
await mkdir(output, { recursive: true });
await copyFile(resolve(root, "docs/LOCAL_LAPTOP_DEPLOYMENT.md"), resolve(output, "START_HERE.md"));
await writeFile(resolve(output, "desktop-build.json"), `${JSON.stringify({ schemaVersion: 3, version, inputSha256: after.sha256, inputFileCount: after.fileCount, sourceCommit: gitAfterBuild?.commit ?? null, sourceClean: gitAfterBuild?.clean ?? false, installerSha256: await hashFile(resolve(output, `BusinessOS Setup ${version}.exe`)), portableSha256: await hashFile(resolve(output, `BusinessOS Portable ${version}.exe`)), executableSha256: await hashFile(resolve(output, "win-unpacked/BusinessOS.exe")), asarSha256: await hashFile(resolve(output, "win-unpacked/resources/app.asar")) }, null, 2)}\n`, { flag: "w" });
