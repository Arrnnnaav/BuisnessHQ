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
const { fetchAiEngine } = await import("./fetch-ai-engine.mjs"); // only once the sources are known to be stable
await fetchAiEngine(root);
const before = desktopInputDigest(root);
// Signing: a classic certificate works through electron-builder's CSC_LINK/CSC_KEY_PASSWORD.
// Azure Artifact Signing is enabled by these variables; the Azure credentials themselves
// stay in AZURE_TENANT_ID/AZURE_CLIENT_ID/AZURE_CLIENT_SECRET and are read by the signer.
const azure = { publisherName: process.env.BUSINESSOS_SIGN_PUBLISHER, endpoint: process.env.AZURE_SIGNING_ENDPOINT, codeSigningAccountName: process.env.AZURE_SIGNING_ACCOUNT, certificateProfileName: process.env.AZURE_SIGNING_PROFILE };
const azureSet = Object.values(azure).filter(Boolean).length;
if (azureSet && azureSet !== 4) throw new Error("Azure signing needs BUSINESSOS_SIGN_PUBLISHER, AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT and AZURE_SIGNING_PROFILE together");
const signArgs = azureSet ? Object.entries(azure).map(([key, value]) => `-c.win.azureSignOptions.${key}=${value}`) : [];
// Never publish from a build; upload the installer, its .blockmap and latest.yml to a GitHub release deliberately.
await run("node_modules/electron-builder/cli.js", ["--win", "--publish", "never", ...signArgs]);
const after = desktopInputDigest(root);
if (before.sha256 !== after.sha256) throw new Error("Desktop release inputs changed during packaging; rebuild from a stable checkout");
const gitAfterBuild = desktopGitState(root);
if (JSON.stringify(gitBeforeBuild) !== JSON.stringify(gitAfterBuild)) throw new Error("Git source state changed during packaging; rebuild from a stable checkout");
const output = resolve(root, "dist-desktop");
await mkdir(output, { recursive: true });
await copyFile(resolve(root, "docs/LOCAL_LAPTOP_DEPLOYMENT.md"), resolve(output, "START_HERE.md"));
await writeFile(resolve(output, "desktop-build.json"), `${JSON.stringify({ schemaVersion: 3, version, inputSha256: after.sha256, inputFileCount: after.fileCount, sourceCommit: gitAfterBuild?.commit ?? null, sourceClean: gitAfterBuild?.clean ?? false, installerSha256: await hashFile(resolve(output, `BusinessOS Setup ${version}.exe`)), portableSha256: await hashFile(resolve(output, `BusinessOS Portable ${version}.exe`)), executableSha256: await hashFile(resolve(output, "win-unpacked/BusinessOS.exe")), asarSha256: await hashFile(resolve(output, "win-unpacked/resources/app.asar")) }, null, 2)}\n`, { flag: "w" });
