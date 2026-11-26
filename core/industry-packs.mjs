import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

export async function loadIndustryPacks(root) {
  const packs = [];
  for (const directory of await readdir(root, { withFileTypes: true })) {
    if (!directory.isDirectory()) continue;
    const pack = JSON.parse(await readFile(resolve(root, directory.name, "manifest.json"), "utf8"));
    if (pack.id !== directory.name || !/^[a-z][a-z0-9-]*$/.test(pack.id) || typeof pack.name !== "string" || typeof pack.industry !== "string" || !Array.isArray(pack.goals) || !pack.goals.every((goal) => typeof goal === "string") || !Array.isArray(pack.checklist) || !pack.checklist.every((item) => typeof item === "string") || !Array.isArray(pack.templates) || !pack.templates.every((item) => typeof item.title === "string" && typeof item.detail === "string")) throw new Error(`Invalid industry pack: ${directory.name}`);
    packs.push(pack);
  }
  return packs.sort((a, b) => a.name.localeCompare(b.name));
}

export function industryPackDefaults(profile, pack) {
  return {
    industry: profile.industry || pack.industry,
    goals: profile.goals?.length ? profile.goals : [...pack.goals],
    industryPack: { id: pack.id, version: pack.version, appliedAt: new Date().toISOString() },
  };
}
