import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyDesktopPackage } from "./verify-desktop-package.mjs";
import { desktopGitState } from "./desktop-build-inputs.mjs";

export const acceptanceChecks = [
  "installedGui",
  "accountAccessAndRecovery",
  "backupRestore",
  "upgradePreservedData",
  "ordinaryUninstallPreservedData",
  "offlineReconnect",
  "singleInstanceLock",
  "unexpectedExitRecovery",
  "highZoomAndKeyboard",
  "diagnosticsExport",
  "publisherVerified",
  "installedExecutableVerified",
  "supportAndUpdatePublished",
];

export function authenticodeStatus(path, { platform = process.platform, run = execFileSync } = {}) {
  if (platform !== "win32") return "Unavailable";
  const script = `(Get-AuthenticodeSignature -LiteralPath '${path.replaceAll("'", "''")}').Status`;
  const windowsPowerShell = win32.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  for (const shell of [windowsPowerShell, "pwsh.exe"]) {
    try { const status = run(shell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "pipe"] }).trim(); if (status) return status; }
    catch { /* Try the other PowerShell installation. */ }
  }
  return "Unavailable";
}

export async function desktopReleasePreflight({ root = resolve("."), signatureStatus, executableSignatureStatus, gitState = desktopGitState } = {}) {
  const base = resolve(root);
  const packageCheck = await verifyDesktopPackage(base);
  const { version, installer } = packageCheck;
  const sources = ["package.json", "apps/dashboard/dist/index.html", "apps/desktop/main.cjs", "apps/desktop/preload.cjs", "apps/desktop/backup-flow.mjs", "apps/desktop/server-lifecycle.mjs", "apps/server.mjs", "apps/request-body.mjs"].map((file) => resolve(base, file));
  const errors = [...packageCheck.errors];
  const currentSource = gitState(base);
  let buildSource = null;
  try { buildSource = JSON.parse(readFileSync(resolve(base, "dist-desktop/desktop-build.json"), "utf8")); } catch { /* Package verification reports the missing or invalid manifest. */ }
  if (!currentSource?.clean) errors.push("The Git working tree must be clean and all desktop source inputs tracked before release.");
  if (buildSource?.sourceClean !== true) errors.push("The installer must be built from a clean Git working tree with tracked source inputs.");
  if (!currentSource?.commit || !buildSource?.sourceCommit || currentSource.commit !== buildSource.sourceCommit) errors.push("The installer source commit must match the current Git revision.");
  const config = JSON.parse(readFileSync(resolve(base, "package.json"), "utf8"));
  if (config.build?.nsis?.deleteAppDataOnUninstall !== false) errors.push("Ordinary uninstall must explicitly preserve app data.");
  for (const file of sources) if (!existsSync(file)) errors.push(`Release input missing: ${file}`);
  if (existsSync(installer) && sources.every(existsSync) && sources.some((file) => statSync(file).mtimeMs > statSync(installer).mtimeMs)) errors.push("Installer is older than a release input; rebuild it.");
  const signature = signatureStatus ?? (existsSync(installer) ? authenticodeStatus(installer) : "Missing");
  if (signature !== "Valid") errors.push(`Installer publisher signature is ${signature}; a valid Authenticode signature is required.`);
  const executable = resolve(base, "dist-desktop/win-unpacked/BusinessOS.exe");
  const executableSignature = executableSignatureStatus ?? (existsSync(executable) ? authenticodeStatus(executable) : "Missing");
  if (executableSignature !== "Valid") errors.push(`Packaged executable publisher signature is ${executableSignature}; a valid Authenticode signature is required.`);
  const sha256 = packageCheck.installerSha256;
  const receiptPath = resolve(base, "dist-desktop/desktop-acceptance.json");
  if (!existsSync(receiptPath)) errors.push("Desktop acceptance receipt missing for this installer.");
  else {
    try {
      const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
      if (receipt.installerSha256 !== sha256) errors.push("Desktop acceptance receipt does not match this installer SHA-256.");
      if (receipt.schemaVersion !== 2) errors.push("Desktop acceptance receipt schema version must be 2.");
      if (!buildSource?.sourceCommit || receipt.sourceCommit !== buildSource.sourceCommit) errors.push("Desktop acceptance receipt source commit does not match the packaged source.");
      if (receipt.cleanMachine !== true) errors.push("Desktop acceptance receipt must attest testing on a clean machine.");
      if (typeof receipt.windowsVersion !== "string" || !receipt.windowsVersion.trim()) errors.push("Desktop acceptance receipt needs the tested Windows version and build.");
      if (typeof receipt.testEnvironment !== "string" || !receipt.testEnvironment.trim()) errors.push("Desktop acceptance receipt needs a test environment description.");
      if (!receipt.testedAt || !Number.isFinite(Date.parse(receipt.testedAt)) || !receipt.tester?.trim()) errors.push("Desktop acceptance receipt needs a test date and tester.");
      for (const check of acceptanceChecks) if (receipt.checks?.[check] !== true) errors.push(`Desktop acceptance incomplete: ${check}.`);
    } catch { errors.push("Desktop acceptance receipt is invalid JSON."); }
  }
  return { verdict: errors.length ? "BLOCKED" : "PASS", version, installer, sha256, signature, executableSignature, errors };
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const report = await desktopReleasePreflight();
  console.log(JSON.stringify(report, null, 2));
  if (report.verdict !== "PASS") process.exitCode = 1;
}
