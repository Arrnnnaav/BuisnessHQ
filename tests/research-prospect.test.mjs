import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";
import { matchingProspectContacts } from "../apps/dashboard/src/plugins/customer-work/prospect-contact-matches.js";

test("research contact suggestions use exact normalized signals and never auto-link", () => {
  const contacts = [{ id: "a", name: "Priya Shah", company: "Small Shop", email: "OWNER@example.test", phone: "+1 (555) 123-4567" }, { id: "b", name: "Other", company: "Different", email: "", phone: "123456" }];
  assert.deepEqual(matchingProspectContacts({ name: "  SMALL   SHOP " }, contacts).map((item) => item.id), ["a"]);
  assert.deepEqual(matchingProspectContacts({ email: "owner@EXAMPLE.test" }, contacts).map((item) => item.id), ["a"]);
  assert.deepEqual(matchingProspectContacts({ phone: "+1 555 123 4567" }, contacts).map((item) => item.id), ["a"]);
  assert.deepEqual(matchingProspectContacts({ phone: "123456" }, contacts), []);
  assert.deepEqual(matchingProspectContacts({}, contacts), []);
  assert.equal(matchingProspectContacts({ name: "same" }, Array.from({ length: 12 }, (_, index) => ({ id: String(index), name: "Same" }))).length, 10);
});

test("reviewed prospects retain source evidence, survive restart and reject duplicate imports", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-prospect-"));
  try {
    const stateFile = join(root, "work.json");
    const store = new CustomerWorkStore({ stateFile });
    await store.load();
    const input = { name: "Example shop", phone: "12345", sourceUrl: "https://example.test/shops/1", observation: "Offers local printing", observedOn: "2026-11-05", dueAt: "2026-12-01T12:00:00.000Z", followUpDate: "2026-12-01" };
    const saved = await store.saveResearchProspect("owner", input);
    assert.equal(saved.contact.email, "");
    assert.equal(saved.lead.research.sourceUrl, input.sourceUrl);
    assert.equal(saved.lead.research.observation, input.observation);
    assert.equal(saved.lead.dueAt, input.dueAt);
    assert.equal(saved.lead.followUpDate, input.followUpDate);
    await assert.rejects(store.saveResearchProspect("owner", input), /already saved/i);
    await assert.rejects(store.saveResearchProspect("owner", { ...input, sourceUrl: "javascript:alert(1)" }), /source url/i);
    await assert.rejects(store.saveResearchProspect("owner", { ...input, observedOn: "2026-02-30" }), /date/i);
    await assert.rejects(store.saveResearchProspect("owner", { ...input, sourceUrl: "https://example.test/invalid-date", dueAt: "not-a-date" }), /date/i);
    await assert.rejects(store.saveResearchProspect("owner", { ...input, sourceUrl: "https://example.test/invalid-day", followUpDate: "2026-02-30" }), /follow-up date/i);
    const linked = await store.saveResearchProspect("owner", { ...input, sourceUrl: "https://example.test/shops/another", contactId: saved.contact.id, email: "ignored@example.test" });
    assert.equal(linked.lead.contactId, saved.contact.id);
    assert.equal(store.list("owner", "contacts").length, 1);
    assert.equal(linked.contact.email, "", "linking must not overwrite contact information");
    const updated = await store.update("owner", "leads", linked.lead.id, { revision: linked.lead.revision, dueAt: "2026-12-03T12:00:00.000Z", followUpDate: "2026-12-03" });
    assert.equal(updated.followUpDate, "2026-12-03");
    const logged = await store.logLeadActivity("owner", linked.lead.id, { revision: updated.revision, type: "call", note: "Called", followUpDueAt: "2026-12-05T23:59:59.000Z", followUpDate: "2026-12-05" });
    assert.equal(logged.followUpDate, "2026-12-05");
    await assert.rejects(store.logLeadActivity("owner", linked.lead.id, { revision: logged.revision, type: "call", note: "Called", followUpDueAt: "2026-12-06T12:00:00.000Z", followUpDate: "2026-13-01" }), /follow-up date/i);
    const legacy = await store.update("owner", "leads", linked.lead.id, { revision: logged.revision, dueAt: "2026-12-06T12:00:00.000Z" });
    assert.equal(legacy.followUpDate, null, "timestamp-only clients must not retain a stale calendar date");
    await assert.rejects(store.saveResearchProspect("other", { ...input, contactId: saved.contact.id }), /contact.*not found/i);
    const reopened = new CustomerWorkStore({ stateFile }); await reopened.load();
    assert.equal(reopened.list("owner", "leads")[0].research.sourceUrl, input.sourceUrl);
    assert.equal(reopened.list("owner", "leads")[0].followUpDate, input.followUpDate);
    assert.equal(reopened.list("other", "leads").length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});
