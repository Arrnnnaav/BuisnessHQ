import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";

export const desktopInputFiles = [
  "package.json", "package-lock.json", "apps/server.mjs", "apps/request-body.mjs", "apps/customer-sync-api.mjs", "apps/task-sync-api.mjs",
  "apps/dashboard/index.html", "apps/dashboard/package.json", "apps/dashboard/vite.config.js",
  "scripts/build-desktop.mjs", "scripts/desktop-build-inputs.mjs", "scripts/fetch-ai-engine.mjs", "docs/licenses/llama.cpp.txt", "docs/LOCAL_LAPTOP_DEPLOYMENT.md",
];
export const desktopInputDirectories = [
  "apps/desktop", "apps/dashboard/src", "apps/dashboard/dist", "apps/dashboard/public", "core",
  "control-plane", "integrations", "plugins", "industry_packs",
];

const excludedDirectory = (relative) => {
  const parts = relative.split("/");
  return parts.includes("tests") || parts.includes(".venv") || parts.includes("__pycache__") || relative.startsWith("plugins/pricing_agent/vendor/") || relative === "plugins/pricing_agent/vendor"
    // Copied from node_modules by the dashboard build; the shipped copy is apps/dashboard/dist/ort.
    || relative === "apps/dashboard/public/ort" || relative === "apps/dashboard/public/pdf";
};
const sensitiveFile = (name) => {
  const lower = name.toLowerCase();
  return (lower === ".env" || (lower.startsWith(".env.") && lower !== ".env.example")) || lower === ".vault-key" || /\.(pfx|p12|pem|key)$/.test(lower);
};

export function desktopInputDigest(root = resolve("."), { includeGenerated = true } = {}) {
  const base = resolve(root);
  const files = [...desktopInputFiles];
  const visit = (relative) => {
    for (const item of readdirSync(resolve(base, relative), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const child = `${relative}/${item.name}`;
      if (item.isDirectory()) { if (!excludedDirectory(child)) visit(child); }
      else if (item.isFile() && !child.endsWith(".pyc")) {
        if (sensitiveFile(item.name)) throw new Error(`Possible secret in desktop release inputs: ${child}. Remove it from the packaging tree before building.`);
        files.push(child);
      }
      else if (item.isSymbolicLink()) throw new Error(`Desktop release input is a symbolic link: ${child}`);
    }
  };
  const roots = desktopInputDirectories.filter((directory) => includeGenerated || directory !== "apps/dashboard/dist");
  for (const directory of roots) visit(directory);
  const digest = createHash("sha256");
  for (const relative of files.sort()) {
    const path = join(base, ...relative.split("/"));
    if (!lstatSync(path).isFile()) throw new Error(`Desktop release input is not a file: ${relative}`);
    digest.update(relative).update("\0").update(createHash("sha256").update(readFileSync(path)).digest("hex")).update("\n");
  }
  return { sha256: digest.digest("hex"), fileCount: files.length, roots: roots.map((item) => item.split("/").join(sep)), files };
}

// Generated dashboard output is verified separately by the input digest. All
// nongenerated release inputs must be tracked, including files hidden by ignore rules.
export function desktopGitState(root = resolve(".")) {
  const base = resolve(root);
  const run = (args) => execFileSync("git", args, { cwd: base, encoding: "utf8", timeout: 15000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    // Compare real paths: Windows temp folders can be 8.3 short names (RUNNER~1) while git
    // reports the long name, and either side may go through a junction or symlink.
    const same = (path) => { const real = realpathSync.native(path); return process.platform === "win32" ? real.toLowerCase() : real; };
    if (same(run(["rev-parse", "--show-toplevel"]).trim()) !== same(base)) return null;
    const commit = run(["rev-parse", "--verify", "HEAD"]).trim();
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(commit)) return null;
    const clean = !run(["status", "--porcelain=v1", "--untracked-files=normal"]).trim();
    // Lowercase tags indicate assume-unchanged; S indicates skip-worktree.
    // Neither may hide tracked release or workflow changes from the check.
    const tracked = new Map(run(["ls-files", "-v", "-z"]).split("\0").filter(Boolean).map((entry) => [entry.slice(2), entry[0]]));
    const inputsTracked = desktopInputDigest(base, { includeGenerated: false }).files.every((file) => tracked.get(file) === "H");
    const noHiddenTrackedFiles = [...tracked.values()].every((flag) => flag === "H");
    return { commit: commit.toLowerCase(), clean: clean && inputsTracked && noHiddenTrackedFiles };
  } catch { return null; }
}
