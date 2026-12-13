import assert from "node:assert/strict";
import { test } from "node:test";
import { TenantStore } from "../core/data/tenant-store.mjs";

test("profile updates wait until a reviewed profile has been used", async () => {
  const store = new TenantStore();
  const owner = { id: "owner", email: "owner@example.test" };
  await store.updateProfile(owner, { legalName: "Original" });
  let release, entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  const review = store.withProfile(owner, async (profile) => {
    assert.equal(profile.legalName, "Original"); entered(); await gate;
    return profile.legalName;
  });
  try {
    await started;
    let saved = false;
    const update = store.updateProfile(owner, { legalName: "Changed" }).then(() => { saved = true; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(saved, false, "a profile write must not overtake an active review");
    release();
    assert.equal(await review, "Original");
    await update;
    assert.equal((await store.get(owner)).profile.legalName, "Changed");
    await assert.rejects(store.withProfile(owner, async () => { throw new Error("review failed"); }), /review failed/);
    await store.updateProfile(owner, { legalName: "Recovered" });
    assert.equal((await store.get(owner)).profile.legalName, "Recovered");
  } finally { release(); await review.catch(() => {}); }
});
