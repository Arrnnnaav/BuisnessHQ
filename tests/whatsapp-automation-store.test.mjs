import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WhatsAppAutomationStore } from "../core/communications/whatsapp-automation-store.mjs";

const owner = "wa-owner", phone = "+919876543210";
async function fixture(clock) { const root = await mkdtemp(join(tmpdir(), "bos-wa-auto-")); const store = new WhatsAppAutomationStore({ stateFile: join(root, "whatsapp-automation.json"), ...(clock ? { clock } : {}) }); await store.load(); return { root, store, stateFile: join(root, "whatsapp-automation.json") }; }

test("requires durable purpose-specific consent and approved provider templates", async () => {
  const { root, store } = await fixture(); try {
    await store.syncTemplates(owner, [{ id: "t1", name: "invoice_due", language: "en", category: "UTILITY", status: "APPROVED", parameterCount: 2 }, { id: "t2", name: "promo", language: "en", category: "MARKETING", status: "APPROVED", parameterCount: 1 }]);
    await assert.rejects(() => store.schedule(owner, { phone, templateName: "invoice_due", language: "en", variables: ["Buyer", "B1"], sendAt: "2026-12-01T09:00:00.000Z", idempotencyKey: "due:1" }), /consent/);
    await store.recordConsent(owner, { phone, source: "checkout", purposes: ["utility"], capturedAt: "2026-11-27T10:00:00.000Z" });
    const scheduled = await store.schedule(owner, { phone, templateName: "invoice_due", language: "en", variables: ["Buyer", "B1"], sendAt: "2026-12-01T09:00:00.000Z", idempotencyKey: "due:1" }); assert.equal(scheduled.status, "scheduled");
    await assert.rejects(() => store.schedule(owner, { phone, templateName: "promo", language: "en", variables: ["Offer"], sendAt: "2026-12-01T10:00:00.000Z", idempotencyKey: "promo:1" }), /marketing consent/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("claims due messages once and reconciles provider delivery statuses", async () => {
  const { root, store } = await fixture(); try {
    await store.configure(owner, { enabled: true, timezone: "Asia/Kolkata", quietHoursStart: 22, quietHoursEnd: 7, dailyLimit: 100, recipientDailyLimit: 3 });
    await store.syncTemplates(owner, [{ id: "t1", name: "invoice_due", language: "en", category: "UTILITY", status: "APPROVED", parameterCount: 1 }]); await store.recordConsent(owner, { phone, source: "invoice", purposes: ["utility"], capturedAt: "2026-11-27T10:00:00.000Z" });
    const message = await store.schedule(owner, { phone, templateName: "invoice_due", language: "en", variables: ["B1"], sendAt: "2026-12-01T09:00:00.000Z", idempotencyKey: "due:1" }); assert.equal((await store.schedule(owner, { phone, templateName: "invoice_due", language: "en", variables: ["B1"], sendAt: "2026-12-01T09:00:00.000Z", idempotencyKey: "due:1" })).id, message.id);
    const claim = await store.claimDue(owner, { now: "2026-12-01T09:00:01.000Z" }); assert.equal(claim.length, 1); assert.deepEqual(await store.claimDue(owner, { now: "2026-12-01T09:00:02.000Z" }), []);
    await store.markSubmitted(owner, message.id, claim[0].claimToken, "wamid.synthetic"); await store.recordProviderStatus(owner, "wamid.synthetic", "delivered", "2026-12-01T09:00:03.000Z");
    assert.equal(store.list(owner)[0].status, "delivered"); assert.deepEqual(store.list("other"), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("defaults automation off and enforces quiet hours and recipient caps", async () => {
  let clock = "2026-12-02T05:00:00.000Z"; const { root, store } = await fixture(() => clock); try {
    await store.syncTemplates(owner, [{ id: "t1", name: "notice", language: "en", category: "UTILITY", status: "APPROVED", parameterCount: 0 }]);
    await store.recordConsent(owner, { phone, source: "account", purposes: ["utility"], capturedAt: "2026-11-27T10:00:00.000Z" });
    await store.schedule(owner, { phone, templateName: "notice", language: "en", variables: [], sendAt: "2026-12-01T09:00:00.000Z", idempotencyKey: "notice:1" });
    assert.deepEqual(await store.claimDue(owner, { now: "2026-12-01T09:00:01.000Z" }), []);
    await store.configure(owner, { enabled: true, timezone: "Asia/Kolkata", quietHoursStart: 20, quietHoursEnd: 8, dailyLimit: 10, recipientDailyLimit: 1 });
    assert.deepEqual(await store.claimDue(owner, { now: "2026-12-01T17:00:00.000Z" }), []);
    const claim = await store.claimDue(owner, { now: "2026-12-02T05:00:00.000Z" });
    clock = "2026-12-02T05:00:01.000Z"; await store.markSubmitted(owner, claim[0].id, claim[0].claimToken, "wamid.first");
    await store.schedule(owner, { phone, templateName: "notice", language: "en", variables: [], sendAt: "2026-12-02T05:00:01.000Z", idempotencyKey: "notice:2" });
    assert.deepEqual(await store.claimDue(owner, { now: "2026-12-02T05:00:02.000Z" }), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects malformed persisted automation state", async () => {
  const { root, stateFile } = await fixture(); try {
    await writeFile(stateFile, JSON.stringify({ schemaVersion: 1, owners: [{ ownerId: owner }] }));
    await assert.rejects(() => new WhatsAppAutomationStore({ stateFile }).load(), /Invalid WhatsApp automation state/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("opt-out cancels pending work and survives restart", async () => {
  const { root, store, stateFile } = await fixture(); try {
    await store.syncTemplates(owner, [{ id: "t1", name: "promo", language: "en", category: "MARKETING", status: "APPROVED", parameterCount: 0 }]); await store.recordConsent(owner, { phone, source: "web-form", purposes: ["utility", "marketing"], capturedAt: "2026-11-27T10:00:00.000Z" });
    await store.schedule(owner, { phone, templateName: "promo", language: "en", variables: [], sendAt: "2026-12-02T09:00:00.000Z", idempotencyKey: "promo:1" }); await store.optOut(owner, { phone, at: "2026-11-28T10:00:00.000Z", source: "STOP" }); assert.equal(store.list(owner)[0].status, "cancelled");
    const restarted = new WhatsAppAutomationStore({ stateFile }); await restarted.load(); await assert.rejects(() => restarted.schedule(owner, { phone, templateName: "promo", language: "en", variables: [], sendAt: "2026-12-03T09:00:00.000Z", idempotencyKey: "promo:2" }), /opted out/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
