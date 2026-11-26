import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";
import { CredentialVault } from "../core/security/credential-vault.mjs";
import { disconnectCustomerPair, loadCustomerPairKey } from "../core/sync/customer-pair-key-store.mjs";
import { openPairInvitation } from "../core/sync/pair-invitation.mjs";
import { acceptCustomerPairInvitation, customerPairRequest, prepareCustomerPairInvitation, sealCustomerPairInvitation } from "../core/sync/customer-pair-invitation.mjs";

test("encrypted customer invitation consumes the persisted challenge once", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-invite-"));
  try {
    const customers = new CustomerWorkStore({ stateFile: join(root, "work.json") });
    const contact = await customers.create("owner", "contacts", { name: "Customer" });
    const vault = new CredentialVault({ stateFile: join(root, "vault.json"), keyFile: join(root, "key") }); await vault.load();
    const challenge = await customers.issueCustomerSyncChallenge("owner", "sender");
    const password = "synthetic pairing password", key = randomBytes(32);
    const expected = { workspace: "owner", sender: "sender", recipient: challenge.deviceId, baseHash: challenge.baseHash, challenge: challenge.token, expiresAt: challenge.expiresAt };
    const invitation = await sealCustomerPairInvitation({ password, ...expected, key });
    assert.equal(JSON.stringify(invitation).includes(key.toString("hex")), false);
    await assert.rejects(openPairInvitation({ password, invitation: invitation.invitation, expected }), /authentication/);
    await assert.rejects(acceptCustomerPairInvitation({ vault, customers, tenantId: "owner", peerId: "sender", password: "wrong pairing password", invitation }), /authentication/);
    await customers.update("owner", "contacts", contact.id, { revision: 1, name: "Changed" });
    await assert.rejects(acceptCustomerPairInvitation({ vault, customers, tenantId: "owner", peerId: "sender", password, invitation }), /baseline differs/);
    assert.equal(Object.keys(vault.entries).length, 0);
    const fresh = await customers.issueCustomerSyncChallenge("owner", "sender");
    const current = await sealCustomerPairInvitation({ password, ...expected, recipient: fresh.deviceId, baseHash: fresh.baseHash, challenge: fresh.token, expiresAt: fresh.expiresAt, key });
    const restarted = new CustomerWorkStore({ stateFile: customers.stateFile }); await restarted.load();
    await acceptCustomerPairInvitation({ vault, customers: restarted, tenantId: "owner", peerId: "sender", password, invitation: current });
    assert.deepEqual(loadCustomerPairKey({ vault, customers: restarted, tenantId: "owner", peerId: "sender" }), key);
    await assert.rejects(acceptCustomerPairInvitation({ vault, customers: restarted, tenantId: "owner", peerId: "sender", password, invitation: current }), /unavailable/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("sender persists a retryable invitation and cancellation prevents request reuse", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-pair-flow-"));
  try {
    const aPath = join(root, "a.json"), bPath = join(root, "b.json");
    const a = new CustomerWorkStore({ stateFile: aPath }); await a.create("owner", "contacts", { name: "Customer" });
    await copyFile(aPath, bPath);
    const b = new CustomerWorkStore({ stateFile: bPath }); await b.load();
    const vaultA = new CredentialVault({ stateFile: join(root, "va.json"), keyFile: join(root, "ka") }); await vaultA.load();
    const vaultB = new CredentialVault({ stateFile: join(root, "vb.json"), keyFile: join(root, "kb") }); await vaultB.load();
    const request = customerPairRequest(await b.issueCustomerSyncChallenge("owner", "a"));
    const password = "synthetic pairing password", context = { vault: vaultA, customers: a, tenantId: "owner", deviceId: "a", password, request };
    const invitation = await prepareCustomerPairInvitation(context);
    const restarted = new CustomerWorkStore({ stateFile: aPath }); await restarted.load();
    assert.deepEqual(await prepareCustomerPairInvitation({ ...context, customers: restarted }), invitation);
    await assert.rejects(prepareCustomerPairInvitation({ ...context, customers: restarted, password: "wrong pairing password" }), /authentication/);
    await acceptCustomerPairInvitation({ vault: vaultB, customers: b, tenantId: "owner", peerId: "a", password, invitation });
    const keyA = loadCustomerPairKey({ vault: vaultA, customers: restarted, tenantId: "owner", peerId: request.recipient });
    const keyB = loadCustomerPairKey({ vault: vaultB, customers: b, tenantId: "owner", peerId: "a" });
    assert.deepEqual(keyA, keyB); keyA.fill(0); keyB.fill(0);
    await disconnectCustomerPair({ vault: vaultA, customers: restarted, tenantId: "owner", peerId: request.recipient });
    const afterCancel = new CustomerWorkStore({ stateFile: aPath }); await afterCancel.load();
    await assert.rejects(prepareCustomerPairInvitation({ ...context, customers: afterCancel }), /canceled/);
    assert.equal(Object.keys(vaultA.entries).length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});
