import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";

test("contact CSV import is tenant-scoped, idempotent and atomic", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-contact-import-"));
  try {
    const store = new CustomerWorkStore({ stateFile: join(root, "contacts.json") }); await store.load();
    const original = await store.create("owner", "contacts", { name: "Original", email: "person@example.test", notes: "Keep this" });
    const csv = 'Name,Company,Email,Phone,Notes\nChanged,,PERSON@example.test,,Overwrite\n"New, Person",Studio,new@example.test,123,"Line one\nLine two"\nNo Email,Shop,,,Walk-in\n';
    assert.deepEqual(await store.importContactsCsv("owner", csv), { imported: 2, skipped: 1 });
    assert.deepEqual(await store.importContactsCsv("owner", csv), { imported: 0, skipped: 3 });
    assert.equal(store.list("owner", "contacts").find((item) => item.id === original.id).notes, "Keep this");
    assert.equal(store.list("owner", "contacts").find((item) => item.email === "new@example.test").notes, "Line one\nLine two");
    assert.deepEqual(await store.importContactsCsv("other", csv), { imported: 3, skipped: 0 });
    await assert.rejects(store.importContactsCsv("owner", "Name,Email\nGood,good@example.test\nBad,not-an-email\n"), /email/i);
    assert.equal(store.list("owner", "contacts").some((item) => item.email === "good@example.test"), false);
    await assert.rejects(store.importContactsCsv("owner", "Name,name\nOne,Two\n"), /duplicate column/i);
    const restarted = new CustomerWorkStore({ stateFile: store.stateFile }); await restarted.load();
    assert.equal(restarted.list("owner", "contacts").length, 3);
  } finally { await rm(root, { recursive: true, force: true }); }
});
