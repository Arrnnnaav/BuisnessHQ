import assert from "node:assert/strict";
import { test } from "node:test";
import { previewCustomerWorkMerge } from "../core/sync/customer-work-preview.mjs";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";
import { quoteReceiptHash } from "../core/data/quote-receipt.mjs";

const contact = (id, email) => ({ id, tenantId: "owner", kind: "contacts", email });
const lead = (id, contactId) => ({ id, tenantId: "owner", kind: "leads", contactId });
const appointment = (id, contactId, startAt, endAt) => ({ id, tenantId: "owner", kind: "appointments", contactId, status: "confirmed", startAt, endAt });
const preview = (base, local, remote) => previewCustomerWorkMerge({ tenantId: "owner", base, local, remote });

test("project-aware previews merge projects while preserving optional customer links", async () => {
  const store = new CustomerWorkStore();
  const person = await store.create("owner", "contacts", { name: "Customer" });
  const linked = await store.create("owner", "projects", { title: "Linked project", contactId: person.id });
  const standalone = await store.create("owner", "projects", { title: "Standalone" });
  const input = { tenantId: "owner", base: [person], local: [person, linked], remote: [person, standalone], includeProjects: true };
  const merged = previewCustomerWorkMerge(input);
  assert.deepEqual(new Set(merged.merged.map((record) => record.id)), new Set([person.id, linked.id, standalone.id]));
  const conflict = previewCustomerWorkMerge({ tenantId: "owner", base: [person], local: [], remote: [person, linked], includeProjects: true });
  assert.equal(conflict.conflicts[0].kind, "missing-contact");
  const resolved = previewCustomerWorkMerge({ tenantId: "owner", base: [person], local: [], remote: [person, linked], includeProjects: true, relationshipChoices: [{ id: person.id, side: "remote" }, { id: linked.id, side: "remote" }] });
  assert.equal(resolved.merged.find((record) => record.id === linked.id).contactId, person.id);
  const edits = previewCustomerWorkMerge({ tenantId: "owner", base: [person, linked], local: [person, { ...linked, title: "Left" }], remote: [person, { ...linked, title: "Right" }], includeProjects: true });
  assert.equal(edits.conflicts[0].id, linked.id);
  assert.throws(() => previewCustomerWorkMerge({ ...input, remote: [{ ...standalone, contactId: "missing" }] }), /invalid relationships/);
  assert.throws(() => preview([], [], [standalone]), /Unsupported/, "existing transfer scope must remain unchanged");
});

test("independent contact and lead additions merge without losing links", () => {
  const existing = contact("a", "a@example.test");
  const added = contact("b", "b@example.test");
  const result = preview([existing], [existing, lead("l", "a")], [existing, added]);
  assert.deepEqual(result.merged.map((item) => item.id), ["a", "b", "l"]);
  assert.deepEqual(result.conflicts, []);
});

test("cross-device deletion, duplicate emails and overlaps require review", () => {
  const a = contact("a", "a@example.test");
  assert.equal(preview([a], [], [a, lead("l", "a")]).conflicts[0].kind, "missing-contact");
  assert.equal(preview([], [contact("a", "same@example.test")], [contact("b", "SAME@example.test")]).conflicts[0].kind, "duplicate-contact-email");
  const left = appointment("x", "a", "2026-11-10T10:00:00Z", "2026-11-10T11:00:00Z");
  const right = appointment("y", "a", "2026-11-10T10:30:00Z", "2026-11-10T11:30:00Z");
  assert.equal(preview([a], [a, left], [a, right]).conflicts[0].kind, "overlapping-appointments");
});

test("invalid source relationships and unsupported collections fail closed", () => {
  assert.throws(() => preview([], [], [lead("l", "missing")]), /invalid relationships/);
  assert.throws(() => preview([], [], [{ id: "x", tenantId: "owner", kind: "messages" }]), /Unsupported/);
  assert.throws(() => preview([], [], [{ ...contact("x", "x@example.test"), tenantId: "other" }]), /cross-workspace/);
});

test("a record ID cannot change collection across snapshots or concurrent additions", () => {
  const person = contact("a", "a@example.test");
  const other = contact("b", "b@example.test");
  const replacement = lead("a", "b");
  assert.throws(() => preview([person, other], [person, other], [other, replacement]), /kind cannot change/);
  assert.throws(() => preview([other], [other, person], [other, replacement]), /kind cannot change/);
});

test("record-level conflict choices cannot produce a dangling customer reference", () => {
  const a = contact("a", "a@example.test");
  const original = lead("l", "a");
  const result = previewCustomerWorkMerge({ tenantId: "owner", base: [a, original], local: [a, { ...original, detail: "Updated" }], remote: [], choices: [{ id: "l", side: "local" }] });
  assert.equal(result.merged, null);
  assert.deepEqual(result.conflicts, [{ kind: "missing-contact", ids: ["a", "l"] }]);
});

test("relationship choices can retain or delete both sides without silently losing unrelated work", () => {
  const a = contact("a", "a@example.test"), b = contact("b", "b@example.test"), newLead = lead("l", "a");
  const input = { tenantId: "owner", base: [a, b], local: [b], remote: [a, b, newLead] };
  assert.throws(() => previewCustomerWorkMerge({ ...input, relationshipChoices: [{ id: "a", side: "remote" }] }), /every affected/);
  const retain = previewCustomerWorkMerge({ ...input, relationshipChoices: [{ id: "a", side: "remote" }, { id: "l", side: "remote" }] });
  assert.deepEqual(retain.merged.map((item) => item.id), ["a", "b", "l"]);
  const remove = previewCustomerWorkMerge({ ...input, relationshipChoices: [{ id: "a", side: "local" }, { id: "l", side: "local" }] });
  assert.deepEqual(remove.merged.map((item) => item.id), ["b"]);
  const unresolved = previewCustomerWorkMerge({ ...input, relationshipChoices: [{ id: "a", side: "local" }, { id: "l", side: "remote" }] });
  assert.equal(unresolved.merged, null);
  assert.equal(unresolved.conflicts[0].kind, "missing-contact");
});

test("approved quote receipts cannot be altered, removed or rewritten by a merge", async () => {
  const store = new CustomerWorkStore();
  const person = await store.create("owner", "contacts", { name: "Customer", email: "customer@example.test" });
  const draft = await store.create("owner", "quotes", { title: "Signs", contactId: person.id, currency: "INR", lines: [{ description: "Design", quantity: 1, unitPrice: "10.00" }] });
  const expectedCustomer = Object.fromEntries(["name", "company", "email", "phone"].map((key) => [key, person[key]]));
  const approved = await store.decideQuote("owner", draft.id, { revision: draft.revision, status: "approved", expectedCustomer });
  const approvalVsDelete = { tenantId: "owner", base: [person, draft], local: [person, approved], remote: [person] };
  assert.equal(previewCustomerWorkMerge(approvalVsDelete).conflicts[0].kind, "delete-edit");
  assert.throws(() => previewCustomerWorkMerge({ ...approvalVsDelete, choices: [{ id: draft.id, side: "remote" }] }), /cannot be removed or rewritten/);
  assert.equal(previewCustomerWorkMerge({ ...approvalVsDelete, choices: [{ id: draft.id, side: "local" }] }).merged.find((record) => record.id === draft.id).status, "approved");
  const base = [person, approved];
  assert.ok(preview(base, base, base).merged);
  const legacyQuote = { ...approved, sellerSnapshot: { businessName: "Old Printer", email: "owner@example.test" } };
  legacyQuote.approvedHash = quoteReceiptHash(legacyQuote);
  assert.ok(preview([person, legacyQuote], [person, legacyQuote], [person, legacyQuote]).merged, "existing receipts without a legal name remain valid");
  for (const approvedAt of [undefined, "invalid", "2026-11-01T00:00:00Z"]) {
    const malformed = { ...approved, approvedAt };
    assert.throws(() => preview([person, malformed], [person, malformed], [person, malformed]), /receipt/i);
  }
  for (const snapshot of ["customer", [], { name: { bad: true } }, { name: "Customer", email: { bad: true } }]) {
    const malformed = { ...approved, contactSnapshot: snapshot }; malformed.approvedHash = quoteReceiptHash(malformed);
    assert.throws(() => preview([person, malformed], [person, malformed], [person, malformed]), /receipt/i);
  }
  const invalidSeller = { ...approved, sellerSnapshot: { businessName: ["bad"] } }; invalidSeller.approvedHash = quoteReceiptHash(invalidSeller);
  assert.throws(() => preview([person, invalidSeller], [person, invalidSeller], [person, invalidSeller]), /receipt/i);
  const invalidLegalName = { ...approved, sellerSnapshot: { legalName: ["bad"] } }; invalidLegalName.approvedHash = quoteReceiptHash(invalidLegalName);
  assert.throws(() => preview([person, invalidLegalName], [person, invalidLegalName], [person, invalidLegalName]), /receipt/i);
  assert.throws(() => preview(base, base, [person, { ...approved, title: "Changed" }]), /receipt/i);
  const rewritten = { ...approved, title: "Changed" }; rewritten.approvedHash = quoteReceiptHash(rewritten);
  assert.throws(() => preview(base, base, [person, rewritten]), /cannot be removed or rewritten/);
  assert.throws(() => preview(base, base, [person, { ...approved, approvedAt: "2020-01-01T00:00:00.000Z" }]), /cannot be removed or rewritten/);
  assert.throws(() => preview(base, base, [person]), /cannot be removed or rewritten/);
  const accepted = await store.decideQuote("owner", approved.id, { revision: approved.revision, status: "accepted", acceptanceNote: "Customer email" });
  assert.ok(preview(base, base, [person, accepted]).merged);
  assert.throws(() => preview([person, accepted], [person, accepted], [person, { ...accepted, acceptanceNote: "Altered" }]), /cannot be removed or rewritten/);
  const declined = { ...approved, status: "declined", acceptanceNote: "Customer call" };
  const conflictingDecisions = { tenantId: "owner", base, local: [person, accepted], remote: [person, declined], choices: [{ id: approved.id, side: "local" }] };
  assert.throws(() => previewCustomerWorkMerge(conflictingDecisions), /cannot be removed or rewritten/, "conflicting final decisions need explicit handling outside this preview");
});
