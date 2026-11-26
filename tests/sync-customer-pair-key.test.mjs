import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CredentialVault } from "../core/security/credential-vault.mjs";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";
import { customerPairVerificationCode, disconnectCustomerPair, loadCustomerPairKey, storeCustomerPair } from "../core/sync/customer-pair-key-store.mjs";
import { customerSnapshotHash } from "../core/sync/customer-snapshot-hash.mjs";

test("verification code binds the workspace, devices, and pairing key", () => {
  const codeFor = (workspace, sender, recipient, key) => customerPairVerificationCode({
    tenantId: workspace, peerId: sender,
    vault: { get: () => key },
    customers: { customerSyncKeyRef: () => "ref", customerSyncReviewState: () => ({ expected: { workspace, sender, recipient } }) },
  });
  const key = "01".repeat(32), code = codeFor("owner", "a", "b", key);
  assert.equal(codeFor("owner", "b", "a", key), code);
  assert.notEqual(codeFor("other", "a", "b", key), code);
  assert.notEqual(codeFor("owner", "a", "c", key), code);
  assert.notEqual(codeFor("owner", "a", "b", "02".repeat(32)), code);
});

test("customer pairing keeps its key in the vault and disconnects safely", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-key-"));
  try {
    const vault = new CredentialVault({ stateFile: join(root, "vault.json"), keyFile: join(root, "key") }); await vault.load();
    const file = join(root, "customers.json"), customers = new CustomerWorkStore({ stateFile: file }), key = randomBytes(32);
    await customers.create("owner", "contacts", { name: "Customer" });
    const context = { vault, customers, tenantId: "owner", deviceId: "a", peerId: "b", key };
    await storeCustomerPair(context);
    assert.equal((await readFile(file, "utf8")).includes(key.toString("hex")), false);
    assert.deepEqual(loadCustomerPairKey(context), key);
    await assert.rejects(storeCustomerPair(context), /already paired/);
    assert.equal(Object.keys(vault.entries).length, 1, "failed setup must remove its unused key");
    const restarted = new CustomerWorkStore({ stateFile: file }); await restarted.load();
    assert.deepEqual(loadCustomerPairKey({ ...context, customers: restarted }), key);
    assert.deepEqual(await disconnectCustomerPair({ ...context, customers: restarted }), { disconnected: true, keyRemoved: true });
    assert.throws(() => loadCustomerPairKey({ ...context, customers: restarted }), /unavailable/);
    assert.equal(Object.keys(vault.entries).length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("sender cannot commit a pairing after its invitation baseline changes", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-baseline-"));
  try {
    const vault = new CredentialVault({ stateFile: join(root, "vault.json"), keyFile: join(root, "key") }); await vault.load();
    const customers = new CustomerWorkStore({ stateFile: join(root, "customers.json") });
    const contact = await customers.create("owner", "contacts", { name: "Before" });
    const expectedBaseHash = customerSnapshotHash("owner", [contact]);
    await customers.update("owner", "contacts", contact.id, { revision: contact.revision, name: "After" });
    await assert.rejects(storeCustomerPair({ vault, customers, tenantId: "owner", deviceId: "a", peerId: "b", key: randomBytes(32), expectedBaseHash }), /baseline changed/);
    assert.equal(Object.keys(vault.entries).length, 0, "failed pairing removes its unused key");
    assert.equal(customers.customerSyncKeyRef("owner", "b"), null);
  } finally { await rm(root, { recursive: true, force: true }); }
});
