import assert from "node:assert/strict";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";

test("sync validation uses customer-store rules for editable records", async () => {
  const store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer", email: "customer@example.test" });
  const lead = await store.create("owner", "leads", { title: "Enquiry", contactId: contact.id });
  const quote = await store.create("owner", "quotes", { title: "Signs", contactId: contact.id, leadId: lead.id, currency: "INR", lines: [{ description: "Design", quantity: 1, unitPrice: "10.00" }] });
  const appointment = await store.create("owner", "appointments", { title: "Call", contactId: contact.id, startAt: "2026-11-10T10:00:00Z", endAt: "2026-11-10T11:00:00Z" });
  const records = [contact, lead, quote, appointment];
  assert.equal(store.validateSyncRecords("owner", records), true);
  for (const bad of [
    { ...contact, name: "" }, { ...contact, email: "bad email" },
    { ...lead, status: "made-up" }, { ...lead, followUpDate: "2026-02-30", dueAt: "2026-02-28T12:00:00.000Z" },
    { ...appointment, endAt: "2026-11-12T10:00:00Z" }, { ...quote, lines: [] },
    { ...contact, name: "  Customer  " }, { ...lead, dueAt: false },
    { ...appointment, startAt: "2026-11-10T10:00:00+00:00" },
  ]) assert.throws(() => store.validateSyncRecords("owner", records.map((item) => item.id === bad.id ? bad : item)));
  assert.throws(() => store.validateSyncRecords("other", records), /Invalid customer sync record/);
  assert.throws(() => store.validateSyncRecords("owner", [...records, contact]), /Invalid customer sync record/);
});

test("pending booking requests do not count as overlapping reservations", async () => {
  const store = new CustomerWorkStore();
  const contact = await store.create("owner", "contacts", { name: "Customer" });
  const appointment = await store.create("owner", "appointments", { title: "Call", contactId: contact.id, startAt: "2026-11-10T10:00:00Z", endAt: "2026-11-10T11:00:00Z" });
  const pending = { ...appointment, id: "pending", booking: { pending: true } };
  assert.equal(store.validateSyncRecords("owner", [contact, appointment, pending]), true);
  assert.throws(() => store.validateSyncRecords("owner", [contact, appointment, { ...pending, booking: undefined }]), /overlaps/);
});
