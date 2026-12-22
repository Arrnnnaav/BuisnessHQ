import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { desktopInputDigest } from "./desktop-build-inputs.mjs";

async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function verifyDesktopPackage(root = resolve(".")) {
  const base = resolve(root);
  const errors = [];
  const version = JSON.parse(readFileSync(resolve(base, "package.json"), "utf8")).version;
  const installer = resolve(base, "dist-desktop", `BusinessOS Setup ${version}.exe`);
  const portable = resolve(base, "dist-desktop", `BusinessOS Portable ${version}.exe`);
  const executable = resolve(base, "dist-desktop/win-unpacked/BusinessOS.exe");
  const asar = resolve(base, "dist-desktop/win-unpacked/resources/app.asar");
  const guideSource = resolve(base, "docs/LOCAL_LAPTOP_DEPLOYMENT.md");
  const guide = resolve(base, "dist-desktop/START_HERE.md");
  const manifest = resolve(base, "dist-desktop/desktop-build.json");
  if (!existsSync(installer)) errors.push("Build the Windows installer for the current version.");
  if (!existsSync(portable)) errors.push("Build the Windows portable executable for the current version.");
  if (!existsSync(executable)) errors.push(`Packaged app file missing: ${executable}`);
  if (!existsSync(asar)) errors.push(`Packaged app file missing: ${asar}`);
  if (!existsSync(guide)) errors.push("Local laptop deployment guide missing; rebuild with npm run build:desktop.");
  if (!existsSync(manifest)) errors.push("Desktop build manifest missing; rebuild with npm run build:desktop.");
  const installerSha256 = existsSync(installer) ? await sha256(installer) : null;
  const portableSha256 = existsSync(portable) ? await sha256(portable) : null;
  if (existsSync(manifest)) {
    try {
      const build = JSON.parse(readFileSync(manifest, "utf8"));
      if (build.schemaVersion !== 3 || build.version !== version || build.installerSha256 !== installerSha256 || build.portableSha256 !== portableSha256) errors.push("Desktop build manifest does not match this installer, portable executable and version; rebuild with the current build script.");
      const inputs = desktopInputDigest(base);
      if (build.inputSha256 !== inputs.sha256 || build.inputFileCount !== inputs.fileCount) errors.push("Desktop release inputs changed since packaging; rebuild the installer.");
      if (existsSync(asar) && build.asarSha256 !== await sha256(asar)) errors.push("Packaged application does not match the desktop build manifest.");
      if (existsSync(executable) && build.executableSha256 !== await sha256(executable)) errors.push("Packaged executable does not match the desktop build manifest.");
      if (existsSync(guide) && existsSync(guideSource) && await sha256(guide) !== await sha256(guideSource)) errors.push("Local laptop deployment guide does not match the reviewed source guide.");
    } catch (error) { errors.push(`Desktop build manifest could not be verified: ${error.message}`); }
  }
  return { verdict: errors.length ? "BLOCKED" : "PASS", version, installer, installerSha256, portable, portableSha256, guide, errors };
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const result = await verifyDesktopPackage();
  console.log(JSON.stringify(result, null, 2));
  if (result.verdict !== "PASS") process.exitCode = 1;
}
