import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { openCustomerSnapshot, sealCustomerSnapshot } from "../core/sync/customer-snapshot-envelope.mjs";
import { customerSnapshotHash } from "../core/sync/customer-snapshot-hash.mjs";
import { reviewCustomerPacket, resolveReviewedCustomerPacket, reviewCustomerReconciliation, reviewCustomerReconciliationSelections, resolveCustomerReconciliation } from "../core/sync/customer-packet-review.mjs";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";

test("project-aware packets have a distinct authenticated scope and review", async () => {
  const key = randomBytes(32), store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer" });
  const project = await store.create("owner", "projects", { title: "New project", contactId: contact.id });
  const base = [contact], options = { includeProjects: true };
  const meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base, options), epoch: 0, sequence: 1 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0, ...options };
  const packet = sealCustomerSnapshot(key, meta, [contact, project], options);
  const args = { key, packet, expected, base, localRecords: [contact] };
  const review = reviewCustomerPacket(args);
  assert.equal(review.merged.find((item) => item.id === project.id).title, "New project");
  assert.deepEqual(review.changes, [{ id: project.id, local: null, remote: project }], "review must show exactly what applying changes locally");
  assert.equal(resolveReviewedCustomerPacket({ ...args, reviewToken: review.reviewToken }).merged.length, 2);
  assert.throws(() => reviewCustomerPacket({ ...args, expected: { ...expected, includeProjects: false } }), /baseline|scope|packet/i);
  assert.throws(() => reviewCustomerPacket({ ...args, packet: { ...packet, scope: "businessos.customer-work.snapshot.v1" } }), /scope|packet|authentication/i);
  assert.throws(() => openCustomerSnapshot(key, { ...packet, scope: "businessos.customer-work.snapshot.v1" }, { ...expected, includeProjects: false }), /authentication/i, "relabeling cannot turn a v2 packet into v1");
  const invalid = sealCustomerSnapshot(key, meta, [contact, { ...project, title: "" }], options);
  assert.throws(() => reviewCustomerPacket({ ...args, packet: invalid }), /title/i);
  assert.notEqual(customerSnapshotHash("owner", base, options), customerSnapshotHash("owner", base));
});

test("linked-record selections must be reviewed against the same packet and workspace", async () => {
  const key = randomBytes(32), store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Linked customer" });
  const project = await store.create("owner", "projects", { title: "Linked project", contactId: contact.id });
  const base = [contact], options = { includeProjects: true };
  const meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base, options), epoch: 0, sequence: 1 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0, ...options };
  const args = { key, packet: sealCustomerSnapshot(key, meta, [contact, project], options), expected, base, localRecords: [] };
  const review = reviewCustomerPacket(args);
  assert.equal(review.conflicts[0].kind, "missing-contact");
  assert.deepEqual(review.relationshipOptions.map((item) => item.id).sort(), [contact.id, project.id].sort());
  const choices = [{ id: contact.id, side: "remote" }, { id: project.id, side: "remote" }];
  const selected = reviewCustomerPacket({ ...args, relationshipChoices: choices });
  assert.equal(selected.reviewToken, review.reviewToken);
  assert.equal(selected.changes.length, 2);
  assert.match(selected.relationshipSelectionToken, /^[a-f0-9]{64}$/);
  const other = reviewCustomerPacket({ ...args, relationshipChoices: choices.map((choice) => ({ ...choice, side: "local" })) });
  assert.notEqual(other.relationshipSelectionToken, selected.relationshipSelectionToken);
  assert.deepEqual(resolveReviewedCustomerPacket({ ...args, reviewToken: selected.reviewToken, relationshipChoices: choices }).merged.length, 2);
});

test("appointment overlap selections must remove the overlap before review can complete", async () => {
  const key = randomBytes(32), store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer" });
  const first = await store.create("owner", "appointments", { title: "First visit", contactId: contact.id, startAt: "2026-11-20T10:00:00Z", endAt: "2026-11-20T11:00:00Z" });
  const second = { ...first, id: "other-appointment", title: "Other visit", startAt: "2026-11-20T10:30:00.000Z", endAt: "2026-11-20T11:30:00.000Z" };
  const base = [contact], meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base), epoch: 0, sequence: 1 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0 };
  const args = { key, packet: sealCustomerSnapshot(key, meta, [contact, second]), expected, base, localRecords: [contact, first] };
  assert.equal(reviewCustomerPacket(args).conflicts[0].kind, "overlapping-appointments");
  const invalid = reviewCustomerPacket({ ...args, relationshipChoices: [{ id: first.id, side: "local" }, { id: second.id, side: "remote" }] });
  assert.equal(invalid.changes, null); assert.equal(invalid.relationshipSelectionToken, null);
  const valid = reviewCustomerPacket({ ...args, relationshipChoices: [{ id: first.id, side: "local" }, { id: second.id, side: "local" }] });
  assert.deepEqual(valid.changes, []); assert.ok(valid.relationshipSelectionToken);
});

test("reconciliation preview binds the selected versions and validates the resulting work", async () => {
  const key = randomBytes(32), store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer" });
  const project = await store.create("owner", "projects", { title: "Project", contactId: contact.id });
  const base = [contact, project], options = { includeProjects: true };
  const meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base, options), epoch: 0, sequence: 2 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 1, ...options };
  const remote = { ...project, title: "Other version" };
  const args = { key, packet: sealCustomerSnapshot(key, meta, [contact, remote], options), expected, base, localRecords: base };
  const local = reviewCustomerReconciliationSelections({ ...args, choices: [{ id: project.id, side: "local" }] });
  const selectedRemote = reviewCustomerReconciliationSelections({ ...args, choices: [{ id: project.id, side: "remote" }] });
  assert.equal(local.reviewToken, selectedRemote.reviewToken);
  assert.notEqual(local.selectionToken, selectedRemote.selectionToken);
  assert.deepEqual(local.changes, []);
  assert.equal(selectedRemote.changes[0].remote.title, "Other version");
  assert.throws(() => reviewCustomerReconciliationSelections({ ...args, choices: [] }), /every sync difference/);
});

test("customer packet review authenticates the peer and binds resolution to the reviewed state", async () => {
  const key = randomBytes(32);
  const store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer", email: "a@example.test" });
  const lead = await store.create("owner", "leads", { title: "Enquiry", contactId: contact.id });
  const base = [contact], local = [], remote = [contact, lead];
  const meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base), epoch: 1, sequence: 2 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 1, lastSequence: 1 };
  const packet = sealCustomerSnapshot(key, meta, remote);
  const input = { key, packet, expected, base, localRecords: local };
  const review = reviewCustomerPacket(input);
  assert.equal(review.sequence, 2);
  assert.equal(review.merged, null);
  const relationshipChoices = [{ id: contact.id, side: "remote" }, { id: lead.id, side: "remote" }];
  assert.deepEqual(resolveReviewedCustomerPacket({ ...input, reviewToken: review.reviewToken, relationshipChoices }).merged.map((item) => item.id).sort(), [contact.id, lead.id].sort());
  assert.throws(() => reviewCustomerPacket({ ...input, key: randomBytes(32) }), /authentication/);
  assert.throws(() => reviewCustomerPacket({ ...input, base: [] }), /baseline/);
  assert.throws(() => reviewCustomerPacket({ ...input, expected: { ...expected, lastSequence: 2 } }), /sequence/);
  assert.throws(() => resolveReviewedCustomerPacket({ ...input, localRecords: [contact], reviewToken: review.reviewToken, relationshipChoices }), (error) => error.code === "SYNC_STALE");
  assert.throws(() => resolveReviewedCustomerPacket({ ...input, localRecords: [{ id: "p", tenantId: "owner", kind: "projects", contactId: "a" }], reviewToken: review.reviewToken, relationshipChoices }), (error) => error.code === "SYNC_STALE");
  const replacement = sealCustomerSnapshot(key, meta, [contact]);
  assert.throws(() => resolveReviewedCustomerPacket({ ...input, packet: replacement, reviewToken: review.reviewToken, relationshipChoices }), (error) => error.code === "SYNC_STALE");
});

test("authenticated review checks references in retained workspace records", async () => {
  const key = randomBytes(32);
  const store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer", email: "a@example.test" });
  const project = await store.create("owner", "projects", { title: "Project", contactId: contact.id });
  const base = [contact], meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base), epoch: 0, sequence: 1 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0 };
  const packet = sealCustomerSnapshot(key, meta, []);
  assert.throws(() => reviewCustomerPacket({ key, packet, expected, base, localRecords: [contact, project] }), /invalid contacts reference/);
  assert.throws(() => reviewCustomerPacket({ key, packet, expected, base }), /full local customer workspace/);
});

test("authenticated review rejects invalid editable fields before offering a merge", async () => {
  const key = randomBytes(32), store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer", email: "a@example.test" });
  const base = [], meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base), epoch: 0, sequence: 1 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 0 };
  const valid = sealCustomerSnapshot(key, meta, [contact]);
  assert.deepEqual(reviewCustomerPacket({ key, packet: valid, expected, base, localRecords: [] }).merged, [contact]);
  const invalid = sealCustomerSnapshot(key, meta, [{ ...contact, name: "" }]);
  assert.throws(() => reviewCustomerPacket({ key, packet: invalid, expected, base, localRecords: [] }), /contact name/);
});

test("reconciliation cannot discard approved quote history", async () => {
  const key = randomBytes(32), store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer", email: "a@example.test" });
  const draft = await store.create("owner", "quotes", { title: "Signs", contactId: contact.id, currency: "INR", lines: [{ description: "Design", quantity: 1, unitPrice: "10.00" }] });
  const expectedCustomer = Object.fromEntries(["name", "company", "email", "phone"].map((field) => [field, contact[field]]));
  const quote = await store.decideQuote("owner", draft.id, { revision: draft.revision, status: "approved", expectedCustomer });
  const base = [contact], meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", baseHash: customerSnapshotHash("owner", base), epoch: 0, sequence: 2 };
  const expected = { workspace: "owner", sender: "a", recipient: "b", baseHash: meta.baseHash, epoch: 0, lastSequence: 1 };
  const args = { key, packet: sealCustomerSnapshot(key, meta, [contact]), expected, base, localRecords: [contact, quote] };
  const review = reviewCustomerReconciliation(args);
  assert.throws(() => resolveCustomerReconciliation({ ...args, reviewToken: review.reviewToken, choices: [{ id: quote.id, side: "remote" }] }), /cannot be removed or rewritten/);
  assert.equal(resolveCustomerReconciliation({ ...args, reviewToken: review.reviewToken, choices: [{ id: quote.id, side: "local" }] }).merged.length, 2);
});
