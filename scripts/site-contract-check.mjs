import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { globMatches, parseManifest } from "../integrations/git-site/connector.mjs";
import { validateSitePayload } from "../plugins/seo/validators.mjs";

// Local handoff check only: deployment, route rendering and owner approvals need separate evidence.
export async function checkSiteContract(sitePath) {
  if (!sitePath) throw new Error("Provide --site=<independent website repository>");
  const root = await realpath(resolve(sitePath));
  const checks = [];
  const files = [];
  const add = (id, passed, detail) => checks.push({ id, passed, detail });
  const checkedPath = async (path) => {
    const actual = await realpath(resolve(root, path));
    const child = relative(root, actual);
    if (isAbsolute(child) || child === ".." || child.startsWith(`..${sep}`)) throw new Error(`${path} resolves outside the website repository`);
    return actual;
  };
  let manifest;
  try { manifest = parseManifest(await readFile(await checkedPath("seo.manifest.json"), "utf8")); }
  catch (error) { return { root, verdict: "BLOCKED", files, checks: [{ id: "manifest", passed: false, detail: error.message }] }; }
  add("manifest", true, "Manifest accepted by the Git-site connector");
  let site;
  try { site = new URL(manifest.site?.url); } catch { /* reported below */ }
  add("site-url", site?.protocol === "https:" && !site.username && !site.password && !/^(?:example\.(?:com|org|net)|localhost)$/.test(site.hostname), "Use the website's real HTTPS URL, without credentials");
  add("default-branch", typeof manifest.site?.defaultBranch === "string" && Boolean(manifest.site.defaultBranch.trim()), "Declare the website's default branch");
  for (const entry of manifest.editable) {
    try {
      const paths = entry.path.includes("*")
        ? (await readdir(await checkedPath(dirname(entry.path)), { withFileTypes: true }))
          .filter((item) => item.isFile() && globMatches(entry.path, `${dirname(entry.path)}/${item.name}`))
          .map((item) => `${dirname(entry.path)}/${item.name}`)
        : [entry.path];
      add(`${entry.path}:present`, paths.length > 0, "Every editable pattern must match a file");
      for (const path of paths) {
        const actual = await checkedPath(path);
        const metadata = await stat(actual);
        if (!metadata.isFile() || metadata.size > 2_000_000) throw new Error(`${path} must be a file under 2 MB`);
        const content = await readFile(actual, "utf8");
        files.push({ path, type: entry.type });
        for (const check of validateSitePayload({ type: entry.type, content })) add(`${path}:${check.code}`, check.passed, check.message);
      }
    } catch (error) { add(`${entry.path}:read`, false, error.message); }
  }
  return { root, siteUrl: manifest.site?.url, defaultBranch: manifest.site?.defaultBranch, verdict: checks.every((check) => check.passed) ? "PASS" : "BLOCKED", files, checks };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = await checkSiteContract(process.argv.find((item) => item.startsWith("--site="))?.slice(7));
    console.log(JSON.stringify(report, null, 2));
    if (report.verdict !== "PASS") process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
