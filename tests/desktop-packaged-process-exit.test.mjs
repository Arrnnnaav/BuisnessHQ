import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { verifyDesktopPackage } from "../scripts/verify-desktop-package.mjs";

test("packaged executable reports clean child exit with the desktop IPC configuration", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  for (let attempt = 0; attempt < 5; attempt++) {
    const child = spawn(resolve("dist-desktop/win-unpacked/BusinessOS.exe"), ["-e", "process.exit(0)"], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"],
    });
    child.stdout.resume(); child.stderr.resume();
    try {
      const result = await new Promise((resolveResult, reject) => {
        const deadline = setTimeout(() => reject(new Error(`Packaged child exit was not reported within 5 seconds (attempt ${attempt + 1})`)), 5000);
        child.once("error", (error) => { clearTimeout(deadline); reject(error); });
        child.once("exit", (code, signal) => { clearTimeout(deadline); resolveResult({ code, signal }); });
      });
      assert.deepEqual(result, { code: 0, signal: null });
    } finally { if (child.exitCode === null && child.signalCode === null) child.kill(); }
  }
});

test("packaged executable reports clean exit after loading the background test fixture", async () => {
  assert.equal((await verifyDesktopPackage()).verdict, "PASS");
  const root = await mkdtemp(join(tmpdir(), "bos-electron-exit-"));
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const child = spawn(resolve("dist-desktop/win-unpacked/BusinessOS.exe"), ["--import", pathToFileURL(resolve("tests/fixtures/pause-gbp-tick.mjs")).href, "-e", "process.exit(0)"], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", BUSINESSOS_DATA_ROOT: root, BUSINESSOS_TEST_APP_ROOT: resolve("dist-desktop/win-unpacked/resources/app.asar") }, windowsHide: true, stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      child.stdout.resume(); child.stderr.resume();
      try {
        const result = await new Promise((resolveResult, reject) => {
          const deadline = setTimeout(() => reject(new Error(`Fixture child exit was not reported within 5 seconds (attempt ${attempt + 1})`)), 5000);
          child.once("error", (error) => { clearTimeout(deadline); reject(error); });
          child.once("exit", (code, signal) => { clearTimeout(deadline); resolveResult({ code, signal }); });
        });
        assert.deepEqual(result, { code: 0, signal: null });
      } finally { if (child.exitCode === null && child.signalCode === null) child.kill(); }
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
