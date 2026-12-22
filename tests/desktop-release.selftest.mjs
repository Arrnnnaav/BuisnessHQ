import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { authenticodeStatus, desktopReleasePreflight as actualPreflight } from "../scripts/desktop-release-preflight.mjs";
import { desktopInputDigest, desktopInputDirectories, desktopInputFiles } from "../scripts/desktop-build-inputs.mjs";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

const commit = "a".repeat(40);
const cleanGit = () => ({ commit, clean: true });
const desktopReleasePreflight = (options) => actualPreflight({ executableSignatureStatus: "Valid", gitState: cleanGit, ...options });

const attemptedShells = [];
assert.equal(authenticodeStatus("C:/test/installer.exe", { platform: "win32", run: (shell) => { attemptedShells.push(shell); if (shell !== "pwsh.exe") throw new Error("Unavailable"); return "NotSigned\r\n"; } }), "NotSigned");
assert.match(attemptedShells[0], /WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
assert.equal(attemptedShells[1], "pwsh.exe");
assert.equal(authenticodeStatus("C:/test/installer.exe", { platform: "win32", run: () => { throw new Error("Unavailable"); } }), "Unavailable");
assert.equal(authenticodeStatus("/test", { platform: "linux", run: () => { throw new Error("Must not run"); } }), "Unavailable");

const root = await mkdtemp(join(tmpdir(), "businessos-desktop-release-"));
try {
  for (const folder of [...desktopInputDirectories, "apps", "dist-desktop/win-unpacked/resources", "scripts", "docs"]) await mkdir(join(root, folder), { recursive: true });
  await mkdir(join(root, "apps/dashboard/src"), { recursive: true });
  const packageFile = join(root, "package.json");
  const packageConfig = { version: "0.1.0", build: { nsis: { deleteAppDataOnUninstall: false } } };
  await writeFile(packageFile, JSON.stringify(packageConfig));
  for (const file of desktopInputFiles.filter((file) => file !== "package.json")) await writeFile(join(root, file), "fixture");
  for (const file of ["apps/task-sync-api.mjs", "apps/dashboard/src/main.jsx", "apps/dashboard/index.html", "apps/dashboard/vite.config.js", "apps/dashboard/package.json"]) await writeFile(join(root, file), "fixture");
  for (const file of ["apps/dashboard/dist/index.html", "apps/desktop/main.cjs", "apps/desktop/preload.cjs", "apps/desktop/backup-flow.mjs", "apps/desktop/server-lifecycle.mjs", "apps/server.mjs", "apps/request-body.mjs", "dist-desktop/win-unpacked/BusinessOS.exe", "dist-desktop/win-unpacked/resources/app.asar", "dist-desktop/START_HERE.md"]) await writeFile(join(root, file), "fixture");
  const installer = join(root, "dist-desktop/BusinessOS Setup 0.1.0.exe");
  const portable = join(root, "dist-desktop/BusinessOS Portable 0.1.0.exe");
  await writeFile(installer, "installer fixture");
  await writeFile(portable, "portable fixture");
  const installerSha256 = createHash("sha256").update("installer fixture").digest("hex");
  const portableSha256 = createHash("sha256").update("portable fixture").digest("hex");
  const receipt = {
    schemaVersion: 2,
    installerSha256,
    sourceCommit: commit,
    testedAt: "2026-10-22T12:00:00Z",
    tester: "Release tester",
    windowsVersion: "Windows 11 24H2 build 26100",
    testEnvironment: "Fresh disposable Windows VM",
    cleanMachine: true,
    checks: {
      installedGui: true,
      accountAccessAndRecovery: true,
      backupRestore: true,
      upgradePreservedData: true,
      ordinaryUninstallPreservedData: true,
      offlineReconnect: true,
      singleInstanceLock: true,
      unexpectedExitRecovery: true,
      highZoomAndKeyboard: true,
      diagnosticsExport: true,
      publisherVerified: true,
      installedExecutableVerified: true,
      supportAndUpdatePublished: true,
    },
  };
  assert.equal((await desktopReleasePreflight({ root, signatureStatus: "NotSigned" })).verdict, "BLOCKED");
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /receipt missing/);
  await writeFile(packageFile, JSON.stringify({ ...packageConfig, build: { nsis: { deleteAppDataOnUninstall: true } } }));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /uninstall.*data/i);
  await writeFile(packageFile, JSON.stringify({ version: "0.1.0" }));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /uninstall.*data/i);
  await writeFile(packageFile, JSON.stringify(packageConfig));
  await utimes(packageFile, new Date(0), new Date(0));
  await writeFile(join(root, "dist-desktop/desktop-acceptance.json"), JSON.stringify(receipt));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /build manifest missing/);
  const buildInputs = desktopInputDigest(root);
  const manifest = { schemaVersion: 3, version: "0.1.0", inputSha256: buildInputs.sha256, inputFileCount: buildInputs.fileCount, installerSha256, portableSha256, executableSha256: createHash("sha256").update("fixture").digest("hex"), asarSha256: createHash("sha256").update("fixture").digest("hex"), sourceCommit: commit, sourceClean: true };
  await writeFile(join(root, "dist-desktop/desktop-build.json"), JSON.stringify(manifest));
  assert.equal((await verifyDesktopPackage(root)).verdict, "PASS");
  assert.equal((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).verdict, "PASS");
  const legacyReceipt = { installerSha256, testedAt: receipt.testedAt, tester: receipt.tester, checks: { installedGui: true, backupRestore: true, upgradePreservedData: true, publisherVerified: true, supportAndUpdatePublished: true } };
  await writeFile(join(root, "dist-desktop/desktop-acceptance.json"), JSON.stringify(legacyReceipt));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /schema version.*source commit.*clean machine.*Windows version.*accountAccessAndRecovery/i);
  await writeFile(join(root, "dist-desktop/desktop-acceptance.json"), JSON.stringify(receipt));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid", gitState: () => ({ commit, clean: false }) })).errors.join(" "), /working tree.*clean/i);
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid", gitState: () => ({ commit: "b".repeat(40), clean: true }) })).errors.join(" "), /source commit/i);
  await writeFile(join(root, "dist-desktop/desktop-build.json"), JSON.stringify({ ...manifest, sourceClean: false }));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /built.*clean/i);
  await writeFile(join(root, "dist-desktop/desktop-build.json"), JSON.stringify(manifest));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid", executableSignatureStatus: "NotSigned" })).errors.join(" "), /executable.*signature/i);
  const sourceDigest = desktopInputDigest(root, { includeGenerated: false });
  await writeFile(join(root, "apps/dashboard/dist/index.html"), "new generated output");
  assert.equal(desktopInputDigest(root, { includeGenerated: false }).sha256, sourceDigest.sha256, "normal dashboard output changes must not count as source edits");
  assert.notEqual(desktopInputDigest(root).sha256, buildInputs.sha256, "the final package digest still covers generated output");
  await writeFile(join(root, "apps/dashboard/dist/index.html"), "fixture");
  for (const file of ["apps/task-sync-api.mjs", "apps/dashboard/src/main.jsx", "apps/dashboard/index.html", "apps/dashboard/vite.config.js", "apps/dashboard/package.json"]) {
    await writeFile(join(root, file), "changed after packaging");
    assert.match((await verifyDesktopPackage(root)).errors.join(" "), /inputs changed since packaging/, `${file} must invalidate the package`);
    await writeFile(join(root, file), "fixture");
  }
  await writeFile(join(root, "dist-desktop/win-unpacked/BusinessOS.exe"), "changed executable");
  assert.match((await verifyDesktopPackage(root)).errors.join(" "), /Packaged executable does not match/);
  await writeFile(join(root, "dist-desktop/win-unpacked/BusinessOS.exe"), "fixture");
  await writeFile(join(root, "core/new-change.mjs"), "new release code");
  assert.match((await verifyDesktopPackage(root)).errors.join(" "), /inputs changed since packaging/);
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /inputs changed since packaging/);
  await rm(join(root, "core/new-change.mjs"));
  await writeFile(join(root, "package-lock.json"), "changed dependency tree");
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /inputs changed since packaging/);
  await writeFile(join(root, "package-lock.json"), "fixture");
  await writeFile(join(root, "dist-desktop/win-unpacked/resources/app.asar"), "changed package");
  assert.match((await verifyDesktopPackage(root)).errors.join(" "), /Packaged application does not match/);
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /Packaged application does not match/);
  await writeFile(join(root, "dist-desktop/win-unpacked/resources/app.asar"), "fixture");
  await writeFile(installer, "tampered installer");
  assert.match((await verifyDesktopPackage(root)).errors.join(" "), /manifest does not match this installer/);
  await writeFile(installer, "installer fixture");
  await writeFile(portable, "tampered portable");
  assert.match((await verifyDesktopPackage(root)).errors.join(" "), /manifest does not match.*portable/i);
  await writeFile(portable, "portable fixture");
  await writeFile(join(root, "dist-desktop/START_HERE.md"), "changed guide");
  assert.match((await verifyDesktopPackage(root)).errors.join(" "), /deployment guide does not match/i);
  await writeFile(join(root, "dist-desktop/START_HERE.md"), "fixture");
  await writeFile(join(root, "dist-desktop/desktop-acceptance.json"), JSON.stringify({ ...receipt, installerSha256: "wrong", checks: { ...receipt.checks, backupRestore: false } }));
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /does not match.*backupRestore/);
  await writeFile(join(root, "dist-desktop/desktop-acceptance.json"), JSON.stringify(receipt));
  const future = new Date(Date.now() + 60_000);
  await utimes(join(root, "apps/desktop/preload.cjs"), future, future);
  assert.match((await desktopReleasePreflight({ root, signatureStatus: "Valid" })).errors.join(" "), /older than a release input/);
  console.log("desktop release preflight self-test passed");
} finally {
  if (resolve(root).startsWith(resolve(tmpdir(), "businessos-desktop-release-"))) await rm(root, { recursive: true, force: true });
}
