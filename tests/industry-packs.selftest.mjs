import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadIndustryPacks, industryPackDefaults } from "../core/industry-packs.mjs";
const packs = await loadIndustryPacks(fileURLToPath(new URL("../industry_packs/", import.meta.url)));
assert.equal(packs.length, 7);
assert.equal(new Set(packs.map((pack) => pack.id)).size, packs.length);
for (const pack of packs) {
  assert.equal(pack.kind, "onboarding"); assert.equal(pack.externalEffects, false);
  assert.ok(pack.checklist.length && pack.templates.length && pack.goals.length);
  const defaults = industryPackDefaults({ industry: "", goals: [] }, pack);
  assert.equal(defaults.industry, pack.industry); assert.deepEqual(defaults.goals, pack.goals);
  const existing = industryPackDefaults({ industry: "Owner-defined", goals: ["Owner goal"], externalWritesEnabled: true }, pack);
  assert.equal(existing.industry, "Owner-defined"); assert.deepEqual(existing.goals, ["Owner goal"]);
  assert.equal(Object.hasOwn(defaults, "externalWritesEnabled"), false);
}
console.log("industry pack self-test passed (seven valid packs, preserved owner facts/goals, no external effects)");
