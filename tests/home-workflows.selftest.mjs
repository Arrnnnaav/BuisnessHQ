import assert from "node:assert/strict";
import { homeWorkflows } from "../apps/dashboard/src/core/home/home-workflows.js";

const now = new Date("2026-10-17T12:00:00Z");
const empty = homeWorkflows({ crmEnabled: false, gbpEnabled: false, now });
assert.equal(empty.length, 3);
assert.match(empty[0].trigger, /Enable CRM/);
const disabledCrm = homeWorkflows({ crmEnabled: false, crmInstalled: true, now })[0];
assert.equal(disabledCrm.href, "/apps");
assert.match(disabledCrm.trigger, /Turn on CRM/);
assert.match(empty[1].trigger, /Enable Google Business/);
assert.match(empty[2].result, /No website publish receipt/);

const cards = homeWorkflows({
  now, crmEnabled: true, gbpEnabled: true,
  leads: [{ title: "Website enquiry", source: "website", status: "new", dueAt: "2026-10-16T12:00:00Z", updatedAt: "2026-10-17T08:00:00Z", acknowledgment: { status: "sent", deliveryStatus: "bounced" } }, { title: "Recently closed", status: "won", updatedAt: "2026-10-17T11:00:00Z" }],
  gbp: { enabled: true, posts: [{ status: "submitted", providerState: "PROCESSING", evidence: { catalogId: "service-1" } }] },
  workflows: [{ action: "Publish PR #7", capability: "site.production.merge", status: "completed", decidedAt: "2026-10-17T10:00:00Z", updatedAt: "2026-10-17T10:00:00Z", execution: { state: "uncertain" } }],
});
assert.equal(cards[0].decision, "Follow-up overdue");
assert.equal(cards[0].trigger, "Website enquiry");
assert.match(cards[0].exception, /Delivery failed/);
assert.match(cards[1].result, /Submitted to Google · PROCESSING/);
assert.equal(homeWorkflows({ gbpEnabled: true, gbp: { enabled: true }, externalWritesEnabled: false })[1].exception, "External writes off; posting paused");
assert.equal(cards[2].decision, "Owner approved");
assert.match(cards[2].result, /No website publish receipt/);
assert.match(cards[2].exception, /uncertain/);
assert.equal(homeWorkflows({ crmEnabled: true, leadError: "CRM offline", gbpEnabled: true, gbpError: "status offline", now })[0].trigger, "CRM records unavailable");
const localNow = new Date(2026, 9, 17, 18);
const followUpCards = homeWorkflows({ now: localNow, crmEnabled: true, leads: [
  { title: "Due today", status: "new", followUpDate: "2026-10-17", dueAt: new Date(2026, 9, 17, 12).toISOString(), updatedAt: "2026-10-17T11:00:00Z" },
  { title: "Past calendar date", status: "new", followUpDate: "2026-10-16", updatedAt: "2026-10-17T10:00:00Z" },
] });
assert.equal(followUpCards[0].trigger, "Past calendar date");
assert.equal(followUpCards[0].decision, "Follow-up overdue");
assert.equal(homeWorkflows({ now: localNow, leads: [{ title: "Due today", status: "new", followUpDate: "2026-10-17", dueAt: new Date(2026, 9, 17, 12).toISOString() }] })[0].decision, "Follow-up scheduled");
assert.equal(homeWorkflows({ now: localNow, leads: [{ title: "Bad date", status: "new", dueAt: "invalid" }] })[0].decision, "Set a follow-up");
console.log("home workflow self-test passed");
