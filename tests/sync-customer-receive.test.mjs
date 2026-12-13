import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";
import { sealCustomerSnapshot } from "../core/sync/customer-snapshot-envelope.mjs";
import { reviewCustomerPacket, reviewCustomerReconciliation } from "../core/sync/customer-packet-review.mjs";
import { customerVerificationCode } from "../core/sync/customer-pair-verification.mjs";

const verify = (store, peerId, deviceId, key, includeProjects = false) => store.confirmCustomerSyncVerification("owner", { peerId, key, peerCode: customerVerificationCode(key, "owner", deviceId, peerId, includeProjects) });

test("project-aware paired stores exchange and checkpoint project work", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-project-sync-"));
  try {
    const pathA = join(root, "a.json"), pathB = join(root, "b.json"), key = randomBytes(32);
    const a = new CustomerWorkStore({ stateFile: pathA });
    const contact = await a.create("owner", "contacts", { name: "Customer" });
    const project = await a.create("owner", "projects", { title: "Original project", contactId: contact.id });
    await copyFile(pathA, pathB);
    const b = new CustomerWorkStore({ stateFile: pathB }); await b.load();
    const pairA = await a.initializeCustomerSyncPair("owner", { deviceId: "a", peerId: "b", key, includeProjects: true });
    const pairB = await b.initializeCustomerSyncPair("owner", { deviceId: "b", peerId: "a", key, includeProjects: true });
    assert.equal(pairA.baseHash, pairB.baseHash);
    await assert.rejects(verify(a, "b", "a", key), /does not match/, "a code for the older scope cannot confirm this pairing");
    await verify(a, "b", "a", key, true); await verify(b, "a", "b", key, true);
    await a.update("owner", "projects", project.id, { revision: project.revision, title: "Updated project" });
    const localProject = await b.create("owner", "projects", { title: "Standalone on B" });
    const fromA = await a.createCustomerSyncSnapshot("owner", { peerId: "b", key });
    const fromB = await b.createCustomerSyncSnapshot("owner", { peerId: "a", key });
    assert.equal(fromA.scope, "businessos.customer-work.snapshot.v2");
    assert.deepEqual(a.retryCustomerSyncSnapshot("owner", { peerId: "b", key }), fromA);
    const reviewB = reviewCustomerPacket({ key, packet: fromA, ...b.customerSyncReviewState("owner", "a") });
    await b.receiveCustomerSyncPacket("owner", { peerId: "a", key, packet: fromA, reviewToken: reviewB.reviewToken });
    const reviewA = reviewCustomerPacket({ key, packet: fromB, ...a.customerSyncReviewState("owner", "b") });
    await a.receiveCustomerSyncPacket("owner", { peerId: "b", key, packet: fromB, reviewToken: reviewA.reviewToken });
    assert.equal(b.list("owner", "projects").find((item) => item.id === project.id).title, "Updated project");
    assert.equal(a.list("owner", "projects").find((item) => item.id === localProject.id).title, "Standalone on B");
    const proofA = await a.prepareCustomerSyncCheckpoint("owner", { peerId: "b", key });
    const proofB = await b.prepareCustomerSyncCheckpoint("owner", { peerId: "a", key });
    assert.equal((await a.commitCustomerSyncCheckpoint("owner", { peerId: "b", key, proof: proofB })).baseHash, (await b.commitCustomerSyncCheckpoint("owner", { peerId: "a", key, proof: proofA })).baseHash);
    const restarted = new CustomerWorkStore({ stateFile: pathB }); await restarted.load();
    assert.equal(restarted.list("owner", "projects").find((item) => item.id === project.id).title, "Updated project");
    assert.equal(restarted.list("owner", "projects").find((item) => item.id === localProject.id).title, "Standalone on B");
    assert.equal(restarted.customerSyncReviewState("owner", "a").expected.includeProjects, true);
    const updated = a.list("owner", "projects").find((item) => item.id === project.id);
    await a.update("owner", "projects", project.id, { revision: updated.revision, title: "Next update" });
    const next = await a.createCustomerSyncSnapshot("owner", { peerId: "b", key });
    const stale = reviewCustomerPacket({ key, packet: next, ...restarted.customerSyncReviewState("owner", "a") });
    await restarted.update("owner", "projects", localProject.id, { revision: localProject.revision, title: "Local work after review" });
    await assert.rejects(restarted.receiveCustomerSyncPacket("owner", { peerId: "a", key, packet: next, reviewToken: stale.reviewToken }), (error) => error.code === "SYNC_STALE");
    assert.equal(restarted.list("owner", "projects").find((item) => item.id === localProject.id).title, "Local work after review");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("customer receive commits reviewed data and replay state together", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-sync-"));
  try {
    const stateFile = join(root, "work.json"), store = new CustomerWorkStore({ stateFile }), key = randomBytes(32);
    const contact = await store.create("owner", "contacts", { name: "Customer", email: "c@example.test" });
    const project = await store.create("owner", "projects", { title: "Project", contactId: contact.id });
    const other = await store.create("other", "contacts", { name: "Other" });
    const base = [contact];
    const { baseHash, epoch } = await store.initializeCustomerSyncPair("owner", { deviceId: "b", peerId: "a", key });
    await assert.rejects(store.createCustomerSyncSnapshot("owner", { peerId: "a", key }), /verify/i);
    await assert.rejects(store.receiveCustomerSyncPacket("owner", { peerId: "a", key, packet: {}, reviewToken: "" }), /verify/i);
    await assert.rejects(store.prepareCustomerSyncCheckpoint("owner", { peerId: "a", key }), /verify/i);
    const originalStateFile = store.stateFile;
    store.stateFile = root;
    await assert.rejects(verify(store, "a", "b", key));
    store.stateFile = originalStateFile;
    assert.equal(store.customerSyncVerified("owner", "a"), false, "failed confirmation write must not enable sync");
    await verify(store, "a", "b", key);
    const meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash, epoch, sequence: 1 };
    const packet = sealCustomerSnapshot(key, meta, [{ ...contact, name: "Updated remotely" }]);
    const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash, epoch, lastSequence: 0 };
    const review = reviewCustomerPacket({ key, packet, expected, base, localRecords: store.records });
    const args = { peerId: "a", key, packet, reviewToken: review.reviewToken };
    const before = await readFile(stateFile, "utf8");
    const originalFile = store.stateFile;
    // Force a write failure without changing the original state file.
    store.stateFile = root;
    await assert.rejects(store.receiveCustomerSyncPacket("owner", args));
    store.stateFile = originalFile;
    assert.equal(await readFile(stateFile, "utf8"), before);
    assert.equal(store.list("owner", "contacts")[0].name, "Customer");
    assert.deepEqual(await store.receiveCustomerSyncPacket("owner", args), { count: 1, sequence: 1 });
    const restarted = new CustomerWorkStore({ stateFile }); await restarted.load();
    assert.equal(restarted.list("owner", "contacts")[0].name, "Updated remotely");
    assert.equal(restarted.list("owner", "projects")[0].id, project.id);
    assert.equal(restarted.list("other", "contacts")[0].id, other.id);
    const currentContact = restarted.list("owner", "contacts")[0];
    await restarted.update("owner", "contacts", currentContact.id, { revision: currentContact.revision, name: "Later local edit" });
    assert.deepEqual(await restarted.receiveCustomerSyncPacket("owner", args), { count: 1, sequence: 1, alreadyApplied: true });
    assert.equal(restarted.list("owner", "contacts")[0].name, "Later local edit");
    await assert.rejects(restarted.receiveCustomerSyncPacket("owner", { ...args, reviewToken: "different" }), /checkpoint required/);
    await assert.rejects(restarted.receiveCustomerSyncPacket("owner", { ...args, packet: { ...packet, scope: "other" } }), /checkpoint required/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("two stores transfer a durable snapshot and retry the same authenticated bytes", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-customer-send-"));
  try {
    const pathA = join(root, "a.json"), pathB = join(root, "b.json"), key = randomBytes(32);
    const a = new CustomerWorkStore({ stateFile: pathA });
    const contact = await a.create("owner", "contacts", { name: "Customer" });
    await copyFile(pathA, pathB);
    const b = new CustomerWorkStore({ stateFile: pathB }); await b.load();
    const pairA = await a.initializeCustomerSyncPair("owner", { deviceId: "a", peerId: "b", key });
    const pairB = await b.initializeCustomerSyncPair("owner", { deviceId: "b", peerId: "a", key });
    await verify(a, "b", "a", key); await verify(b, "a", "b", key);
    assert.equal(pairA.baseHash, pairB.baseHash);
    await a.update("owner", "contacts", contact.id, { revision: contact.revision, name: "New name" });
    const packet = await a.createCustomerSyncSnapshot("owner", { peerId: "b", key });
    const packetB = await b.createCustomerSyncSnapshot("owner", { peerId: "a", key });
    const restarted = new CustomerWorkStore({ stateFile: pathA }); await restarted.load();
    assert.deepEqual(restarted.retryCustomerSyncSnapshot("owner", { peerId: "b", key }), packet);
    await assert.rejects(restarted.createCustomerSyncSnapshot("owner", { peerId: "b", key }), /already sent/);
    assert.throws(() => restarted.retryCustomerSyncSnapshot("owner", { peerId: "b", key: randomBytes(32) }), /pairing not found/);
    const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: pairB.baseHash, epoch: 0, lastSequence: 0 };
    const review = reviewCustomerPacket({ key, packet, expected, base: [contact], localRecords: b.records });
    await b.receiveCustomerSyncPacket("owner", { peerId: "a", key, packet, reviewToken: review.reviewToken });
    assert.equal(b.list("owner", "contacts")[0].name, "New name");
    const expectedA = { workspace: "owner", sender: "b", recipient: "a", baseHash: pairA.baseHash, epoch: 0, lastSequence: 0 };
    const reviewA = reviewCustomerPacket({ key, packet: packetB, expected: expectedA, base: [contact], localRecords: restarted.records });
    await restarted.receiveCustomerSyncPacket("owner", { peerId: "b", key, packet: packetB, reviewToken: reviewA.reviewToken });
    const added = await restarted.create("owner", "contacts", { name: "Added after exchange" });
    const reconciledPacket = await restarted.createCustomerSyncSnapshot("owner", { peerId: "b", key, reconcile: true });
    const reconcileExpected = { ...expected, lastSequence: 1 };
    const reconcileReview = reviewCustomerReconciliation({ key, packet: reconciledPacket, expected: reconcileExpected, base: [contact], localRecords: b.records });
    assert.deepEqual(reconcileReview.differences.map((item) => item.id), [added.id]);
    await assert.rejects(b.receiveCustomerSyncPacket("owner", { peerId: "a", key, packet: reconciledPacket, reviewToken: reconcileReview.reviewToken, choices: [], reconcile: true }), /every sync difference/);
    await b.receiveCustomerSyncPacket("owner", { peerId: "a", key, packet: reconciledPacket, reviewToken: reconcileReview.reviewToken, choices: [{ id: added.id, side: "remote" }], reconcile: true });
    const proofA = await restarted.prepareCustomerSyncCheckpoint("owner", { peerId: "b", key });
    const proofB = await b.prepareCustomerSyncCheckpoint("owner", { peerId: "a", key });
    await assert.rejects(restarted.commitCustomerSyncCheckpoint("owner", { peerId: "b", key, proof: { ...proofB, mac: "0".repeat(64) } }), /authentication/);
    const resultA = await restarted.commitCustomerSyncCheckpoint("owner", { peerId: "b", key, proof: proofB });
    const resultB = await b.commitCustomerSyncCheckpoint("owner", { peerId: "a", key, proof: proofA });
    assert.equal(resultA.epoch, 1); assert.equal(resultA.baseHash, resultB.baseHash);
    assert.deepEqual(await restarted.commitCustomerSyncCheckpoint("owner", { peerId: "b", key, proof: proofB }), { ...resultA, alreadyApplied: true });
    const again = new CustomerWorkStore({ stateFile: pathA }); await again.load();
    assert.deepEqual(again.lastCustomerSyncCheckpointProof("owner", "b"), proofA);
    const next = await again.createCustomerSyncSnapshot("owner", { peerId: "b", key });
    assert.equal(next.epoch, 1); assert.equal(next.sequence, 3);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("customer receive rejects a changed workspace and concurrent replay", async () => {
  const store = new CustomerWorkStore(), key = randomBytes(32);
  const contact = await store.create("owner", "contacts", { name: "Customer" });
  const base = [contact], { baseHash, epoch } = await store.initializeCustomerSyncPair("owner", { deviceId: "b", peerId: "a", key });
  await verify(store, "a", "b", key);
  const packet = sealCustomerSnapshot(key, { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash, epoch, sequence: 1 }, [{ ...contact, name: "Remote" }]);
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash, epoch, lastSequence: 0 };
  const review = reviewCustomerPacket({ key, packet, expected, base, localRecords: store.records });
  await store.create("owner", "projects", { title: "New work", contactId: contact.id });
  await assert.rejects(store.receiveCustomerSyncPacket("owner", { peerId: "a", key, packet, reviewToken: review.reviewToken }), (error) => error.code === "SYNC_STALE");
  const current = reviewCustomerPacket({ key, packet, expected, base, localRecords: store.records });
  const args = { peerId: "a", key, packet, reviewToken: current.reviewToken };
  const outcomes = await Promise.allSettled([store.receiveCustomerSyncPacket("owner", args), store.receiveCustomerSyncPacket("owner", args)]);
  assert.equal(outcomes.filter((result) => result.status === "fulfilled").length, 2);
  assert.equal(outcomes.filter((result) => result.value.alreadyApplied === true).length, 1);
});
