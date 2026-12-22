import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";

test("customer pairing challenges persist, bind the baseline, and are consumed atomically", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-challenge-"));
  try {
    const stateFile = join(root, "customer-work.json"), store = new CustomerWorkStore({ stateFile }), key = randomBytes(32);
    const contact = await store.create("owner", "contacts", { name: "Customer" });
    const challenge = await store.issueCustomerSyncChallenge("owner", "sender");
    const reopened = new CustomerWorkStore({ stateFile }); await reopened.load();
    assert.deepEqual(reopened.pendingCustomerSyncChallenge("owner"), challenge);
    const args = { deviceId: challenge.deviceId, peerId: "sender", key, challengeToken: challenge.token };
    await assert.rejects(reopened.initializeCustomerSyncPair("owner", { ...args, challengeToken: null }), /confirmed or canceled/);
    await reopened.update("owner", "contacts", contact.id, { revision: 1, name: "Changed" });
    await assert.rejects(reopened.initializeCustomerSyncPair("owner", args), /baseline differs/);
    const next = await reopened.issueCustomerSyncChallenge("owner", "sender");
    await assert.rejects(reopened.cancelCustomerSyncChallenge("owner", challenge.token), /changed/);
    await reopened.initializeCustomerSyncPair("owner", { ...args, deviceId: next.deviceId, challengeToken: next.token });
    const restarted = new CustomerWorkStore({ stateFile }); await restarted.load();
    assert.equal(restarted.pendingCustomerSyncChallenge("owner"), null);
    await assert.rejects(restarted.initializeCustomerSyncPair("owner", { ...args, deviceId: next.deviceId, challengeToken: next.token }), /already paired/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("canceled customer pairing challenges cannot be consumed", async () => {
  const store = new CustomerWorkStore(), key = randomBytes(32);
  const challenge = await store.issueCustomerSyncChallenge("owner", "sender");
  await store.cancelCustomerSyncChallenge("owner", challenge.token);
  await assert.rejects(store.initializeCustomerSyncPair("owner", { deviceId: challenge.deviceId, peerId: "sender", key, challengeToken: challenge.token }), /challenge/);
});
