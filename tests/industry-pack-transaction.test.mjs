import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TenantStore } from "../core/data/tenant-store.mjs";

test("pack defaults use the profile at the point of the serialized write", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-pack-transaction-"));
  try {
    const file = join(root, "tenants.json");
    const store = new TenantStore({ stateFile: file });
    const owner = { id: "owner", email: "owner@example.test" };
    await store.get(owner);
    const pack = { id: "printing", version: "1", industry: "Printing", goals: ["Pack goal"] };
    const saved = store.updateProfile(owner, { businessName: "My Shop", industry: "Custom industry", goals: ["Owner goal"] });
    const applied = store.applyIndustryPack(owner, pack);
    await saved;
    const result = await applied;
    assert.equal(result.businessName, "My Shop");
    assert.equal(result.industry, "Custom industry");
    assert.deepEqual(result.goals, ["Owner goal"]);
    assert.equal(result.industryPack.id, "printing");
    const reloaded = new TenantStore({ stateFile: file });
    await reloaded.load();
    assert.deepEqual((await reloaded.get(owner)).profile, result);
    const fresh = { id: "second", email: "second@example.test" };
    const defaults = await store.applyIndustryPack(fresh, pack);
    assert.equal(defaults.industry, "Printing");
    assert.deepEqual(defaults.goals, ["Pack goal"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
