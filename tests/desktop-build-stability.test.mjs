import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { desktopGitState, desktopInputDigest, desktopInputDirectories, desktopInputFiles } from "../scripts/desktop-build-inputs.mjs";

test("release provenance requires a clean revision and tracked package inputs", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-build-git-"));
  const git = (args) => { const result = spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 15000 }); assert.equal(result.status, 0, result.stderr); };
  try {
    for (const directory of [...desktopInputDirectories, "scripts", "docs", "node_modules/vite/bin", "node_modules/electron-builder"]) await mkdir(join(root, directory), { recursive: true });
    for (const file of desktopInputFiles) await writeFile(join(root, file), "fixture");
    await writeFile(join(root, "docs/LOCAL_LAPTOP_DEPLOYMENT.md"), "fixture guide");
    await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.1.0", type: "module" }));
    for (const file of ["build-desktop.mjs", "desktop-build-inputs.mjs"]) await copyFile(resolve("scripts", file), join(root, "scripts", file));
    await writeFile(join(root, "scripts/fetch-ai-engine.mjs"), "export const fetchAiEngine = async () => {};"); // no network in this test
    await writeFile(join(root, "node_modules/vite/bin/vite.js"), "import {writeFileSync} from 'node:fs'; writeFileSync('dist/index.html','generated');");
    await writeFile(join(root, "node_modules/electron-builder/cli.js"), "import {mkdirSync,writeFileSync} from 'node:fs'; mkdirSync('dist-desktop/win-unpacked/resources',{recursive:true}); for (const f of ['dist-desktop/BusinessOS Setup 0.1.0.exe','dist-desktop/BusinessOS Portable 0.1.0.exe','dist-desktop/win-unpacked/BusinessOS.exe','dist-desktop/win-unpacked/resources/app.asar']) writeFileSync(f,'fixture');");
    await writeFile(join(root, ".gitignore"), "apps/dashboard/dist/\nnode_modules/\ndist-desktop/\ncore/hidden-source.mjs\n");
    git(["init", "-q"]);
    git(["add", "-A"]);
    git(["-c", "user.name=Test", "-c", "user.email=test@example.test", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture"]);
    const original = desktopGitState(root);
    assert.equal(original.clean, true);
    const build = spawnSync(process.execPath, ["scripts/build-desktop.mjs"], { cwd: root, encoding: "utf8", timeout: 30000 });
    assert.equal(build.status, 0, build.stderr);
    const manifest = JSON.parse(await readFile(join(root, "dist-desktop/desktop-build.json"), "utf8"));
    assert.equal(manifest.schemaVersion, 3);
    assert.match(manifest.portableSha256, /^[a-f0-9]{64}$/);
    assert.equal(await readFile(join(root, "dist-desktop/START_HERE.md"), "utf8"), "fixture guide");
    assert.equal(manifest.sourceCommit, original.commit);
    assert.equal(manifest.sourceClean, true);
    git(["update-index", "--assume-unchanged", ".gitignore"]);
    assert.equal(desktopGitState(root).clean, false, "hidden Git state outside the package must not qualify as a clean checkout");
    git(["update-index", "--no-assume-unchanged", ".gitignore"]);
    git(["update-index", "--assume-unchanged", "apps/server.mjs"]);
    await writeFile(join(root, "apps/server.mjs"), "changed behind Git's assume-unchanged flag");
    assert.equal(desktopGitState(root).clean, false, "assume-unchanged must not hide modified packaged source");
    git(["update-index", "--no-assume-unchanged", "apps/server.mjs"]);
    await writeFile(join(root, "apps/server.mjs"), "fixture");
    git(["update-index", "--skip-worktree", "apps/server.mjs"]);
    assert.equal(desktopGitState(root).clean, false, "skip-worktree must not hide packaged source");
    git(["update-index", "--no-skip-worktree", "apps/server.mjs"]);
    await writeFile(join(root, "core/hidden-source.mjs"), "ignored but package-included");
    assert.equal(desktopGitState(root).clean, false, "ignored source inputs must not be attributed to the commit");
    await rm(join(root, "core/hidden-source.mjs"));
    await writeFile(join(root, "core/untracked-source.mjs"), "untracked");
    assert.equal(desktopGitState(root).clean, false);
    await rm(join(root, "core/untracked-source.mjs"));
    await writeFile(join(root, "apps/server.mjs"), "modified");
    assert.equal(desktopGitState(root).clean, false);
  } finally { if (resolve(root).startsWith(resolve(tmpdir(), "bos-build-git-"))) await rm(root, { recursive: true, force: true }); }
});

test("desktop packaging refuses common secret files in included source directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-build-secrets-"));
  try {
    for (const directory of [...desktopInputDirectories, "scripts", "docs"]) await mkdir(join(root, directory), { recursive: true });
    for (const file of desktopInputFiles) await writeFile(join(root, file), "fixture");
    const secret = join(root, "plugins", ".env.production");
    await writeFile(secret, "synthetic-only");
    assert.throws(() => desktopInputDigest(root), /secret.*plugins\/\.env\.production/i);
    await rm(secret);
    await writeFile(join(root, "integrations", "test-certificate.pfx"), "synthetic-only");
    assert.throws(() => desktopInputDigest(root), /secret.*test-certificate\.pfx/i);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("desktop build refuses source changes during dashboard compilation", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-build-stability-"));
  try {
    for (const directory of [...desktopInputDirectories, "scripts", "docs", "node_modules/vite/bin", "node_modules/electron-builder"]) await mkdir(join(root, directory), { recursive: true });
    for (const file of desktopInputFiles) await writeFile(join(root, file), "fixture");
    await writeFile(join(root, "package.json"), JSON.stringify({ version: "0.1.0", type: "module" }));
    for (const file of ["build-desktop.mjs", "desktop-build-inputs.mjs"]) await copyFile(resolve("scripts", file), join(root, "scripts", file));
    await writeFile(join(root, "apps/dashboard/src/main.jsx"), "original source");
    await writeFile(join(root, "node_modules/vite/bin/vite.js"), "import { writeFileSync } from 'node:fs'; writeFileSync('src/main.jsx', 'changed during compilation'); writeFileSync('dist/index.html', 'generated');");
    await writeFile(join(root, "node_modules/electron-builder/cli.js"), "import { writeFileSync } from 'node:fs'; writeFileSync('builder-ran', 'yes');");
    const run = spawnSync(process.execPath, ["scripts/build-desktop.mjs"], { cwd: root, encoding: "utf8", timeout: 20000 });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /inputs changed during dashboard build/i);
    assert.equal(existsSync(join(root, "builder-ran")), false, "packaging must not start with an inconsistent dashboard");
  } finally {
    if (resolve(root).startsWith(resolve(tmpdir(), "bos-build-stability-"))) await rm(root, { recursive: true, force: true });
  }
});
