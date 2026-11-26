import { spawn } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { verifyDesktopPackage } from "./verify-desktop-package.mjs";

const verification = await verifyDesktopPackage();
if (verification.verdict !== "PASS") throw new Error(`Rebuild the current desktop package: ${verification.errors.join(" ")}`);
const executable = resolve("dist-desktop/win-unpacked/BusinessOS.exe");
const asar = resolve("dist-desktop/win-unpacked/resources/app.asar");
await access(executable); await access(asar);
const root = await mkdtemp(join(tmpdir(), "businessos-packaged-sync-"));
try {
  const child = spawn(executable, [resolve("tests/fixtures/packaged-customer-sync.mjs")], {
    windowsHide: true, stdio: "inherit", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", BUSINESSOS_SYNC_TEST_ROOT: root, BUSINESSOS_SYNC_TEST_ASAR: asar },
  });
  const code = await new Promise((resolveExit, reject) => { child.once("error", reject); child.once("exit", (status, signal) => signal ? reject(new Error(`Packaged sync test terminated: ${signal}`)) : resolveExit(status)); });
  if (code !== 0) throw new Error(`Packaged sync test failed with exit code ${code}`);
} finally { await rm(root, { recursive: true, force: true }); }
