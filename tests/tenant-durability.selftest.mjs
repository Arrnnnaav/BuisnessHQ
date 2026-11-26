import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TenantStore } from "../core/data/tenant-store.mjs";

const root = await mkdtemp(join(tmpdir(), "businessos-tenant-durability-"));
const owner = { id: "a", email: "a@example.test" };
try {
  const stateFile = join(root, "tenants.json"), store = new TenantStore({ stateFile }); await store.load();
  const fresh = await store.get(owner);
  assert.equal(fresh.profile.country, ""); assert.equal(fresh.profile.currency, ""); assert.equal(fresh.profile.timezone, "");
  await assert.rejects(store.importCatalog(owner, [{ sku: "PRICED", name: "Priced", price: 10 }]), /currency/);
  await assert.rejects(store.importCatalog(owner, [{ sku: "INVALID", name: "Invalid", price: "oops", currency: "USD" }]), /non-negative/);
  await assert.rejects(store.updateProfile(owner, { currency: "ABCDEF" }), /currency/);
  await assert.rejects(store.updateProfile(owner, { timezone: "Nowhere/Unknown" }), /time zone/);
  await Promise.all(Array.from({ length: 10 }, (_, index) => Promise.all([
    store.updateProfile(owner, { [`field${index}`]: index }),
    store.importCatalog(owner, [{ sku: `SKU${index}`, name: `Item ${index}` }]),
    store.addSeoAudit(owner, { id: `audit${index}` }),
    store.saveSeoExperiment(owner, { id: `experiment${index}`, status: "PROPOSED" }),
    store.installPackage(owner, { type: "skill", id: `skill${index}`, version: "1.0.0" }),
  ])));
  const tenant = await store.get(owner); assert.equal(tenant.catalog.length, 10); assert.equal(tenant.seoAudits.length, 10); assert.equal(tenant.seoExperiments.length, 10); assert.equal(tenant.packages.length, 10);
  for (let index = 0; index < 10; index++) assert.equal(tenant.profile[`field${index}`], index);
  assert.equal((await store.get({ id: "b" })).catalog.length, 0);
  tenant.profile.businessName = "Uncommitted"; assert.notEqual((await store.get(owner)).profile.businessName, "Uncommitted");
  const changes = { businessName: "Snapshot" }; const changed = store.updateProfile(owner, changes); changes.businessName = "Mutated"; assert.equal((await changed).businessName, "Snapshot");
  const experiment = { id: "stable-id" }; const saved = store.saveSeoExperiment(owner, experiment); experiment.id = "Changed"; assert.equal((await saved).id, "stable-id");
  const restored = new TenantStore({ stateFile }); await restored.load(); assert.deepEqual(await restored.get(owner), await store.get(owner));
  const before = await store.get(owner), disk = await readFile(stateFile, "utf8");
  const blocked = join(root, "parent-file"); await writeFile(blocked, "keep"); store.stateFile = join(blocked, "tenant.json");
  await assert.rejects(store.updateProfile(owner, { businessName: "Unsaved" }));
  await assert.rejects(store.importCatalog(owner, [{ sku: "Unsaved", name: "Unsaved" }]));
  await assert.rejects(store.saveSeoExperiment(owner, { id: "Unsaved" }));
  await assert.rejects(store.uninstallPackage(owner, "skill", "skill0"));
  await assert.rejects(store.get({ id: "uncommitted-owner" }));
  assert.equal(store.tenants.has("uncommitted-owner"), false);
  assert.deepEqual(await store.get(owner), before); assert.equal(await readFile(stateFile, "utf8"), disk);
  store.stateFile = stateFile; await store.setPackageState(owner, "skill", "skill0", "disabled");
  await writeFile(stateFile, JSON.stringify({ tenants: [before, before] })); await assert.rejects(new TenantStore({ stateFile }).load(), /duplicate/);
  await writeFile(stateFile, "{}"); await assert.rejects(new TenantStore({ stateFile }).load(), /Invalid tenant/); assert.equal(await readFile(stateFile, "utf8"), "{}");
  console.log("tenant durability self-test passed (concurrent collection updates, snapshots, failed writes, restart and invalid state)");
} finally { await rm(root, { recursive: true, force: true }); }
