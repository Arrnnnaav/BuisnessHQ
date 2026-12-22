import assert from "node:assert/strict";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";
import { checkCustomerWorkspaceMerge } from "../core/sync/customer-workspace-check.mjs";

test("project-aware workspace preview validates projects without duplicating retained records", async () => {
  const store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer" });
  const project = await store.create("owner", "projects", { title: "Project", contactId: contact.id });
  const standalone = await store.create("owner", "projects", { title: "Standalone" });
  const merged = [contact, project, standalone];
  assert.equal(store.validateSyncRecords("owner", merged, { includeProjects: true }), true);
  assert.equal(checkCustomerWorkspaceMerge({ tenantId: "owner", localRecords: store.records, merged, includeProjects: true }).length, 3);
  assert.throws(() => store.validateSyncRecords("owner", [contact, { ...project, title: "" }], { includeProjects: true }), /title/i);
  assert.throws(() => checkCustomerWorkspaceMerge({ tenantId: "owner", localRecords: store.records, merged }), /Unsupported/);
});

test("customer merge preserves references from unsynced workspace collections", async () => {
  const store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer", email: "customer@example.test" });
  const project = await store.create("owner", "projects", { title: "Project", contactId: contact.id });
  const check = (merged, localRecords = store.records) => checkCustomerWorkspaceMerge({ tenantId: "owner", localRecords, merged });
  assert.deepEqual(check([contact]), [contact]);
  assert.throws(() => check([]), /invalid contacts reference/);
  assert.throws(() => check([contact], [contact, { ...project, id: contact.id }]), /record ID/);
  assert.deepEqual(check([], [contact, { ...project, tenantId: "other" }]), [], "other workspaces must not block this workspace");
});

test("booking slot and appointment links cannot dangle after a merge", () => {
  const contact = { id: "c", tenantId: "owner", kind: "contacts", email: "c@example.test" };
  const appointment = { id: "a", tenantId: "owner", kind: "appointments", contactId: "c", status: "confirmed", startAt: "2026-11-10T10:00:00Z", endAt: "2026-11-10T11:00:00Z", booking: { slotId: "s" } };
  const slot = { id: "s", tenantId: "owner", kind: "booking_slots", appointmentId: "a" };
  assert.deepEqual(checkCustomerWorkspaceMerge({ tenantId: "owner", localRecords: [contact, appointment, slot], merged: [contact, appointment] }), [appointment, contact]);
  assert.throws(() => checkCustomerWorkspaceMerge({ tenantId: "owner", localRecords: [contact, appointment, slot], merged: [contact] }), /invalid appointments reference/);
  assert.throws(() => checkCustomerWorkspaceMerge({ tenantId: "owner", localRecords: [contact], merged: [contact, appointment] }), /invalid booking_slots reference/);
});

test("confirmed appointments and retained booking slots must agree", () => {
  const contact = { id: "c", tenantId: "owner", kind: "contacts", email: "c@example.test" };
  const appointment = { id: "a", tenantId: "owner", kind: "appointments", contactId: "c", status: "confirmed", startAt: "2026-11-10T10:00:00Z", endAt: "2026-11-10T11:00:00Z", booking: { slotId: "s", pending: false, confirmedAt: "2026-11-01T00:00:00.000Z" } };
  const slot = { id: "s", tenantId: "owner", kind: "booking_slots", status: "claimed", appointmentId: "a" };
  const check = (localRecords, merged) => checkCustomerWorkspaceMerge({ tenantId: "owner", localRecords, merged });
  assert.equal(check([contact, appointment, slot], [contact, appointment]).length, 2);
  assert.throws(() => check([contact, appointment, { ...slot, status: "open", appointmentId: undefined }], [contact, appointment]), /confirmed booking inconsistent/);
  const unrelated = { ...appointment, booking: { ...appointment.booking, slotId: "other" } };
  assert.throws(() => check([contact, unrelated, slot, { id: "other", tenantId: "owner", kind: "booking_slots", status: "claimed", appointmentId: "a" }], [contact, unrelated]), /claimed slot inconsistent/);
});
