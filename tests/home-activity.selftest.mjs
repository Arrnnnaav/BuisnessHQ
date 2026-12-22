import assert from "node:assert/strict";
import { activityLabel, visibleActivity } from "../apps/dashboard/src/core/home/home-activity.js";

assert.equal(activityLabel({ action: "customer-work.post", kind: "contacts" }), "Added a customer");
assert.equal(activityLabel({ action: "customer-work.put", kind: "leads" }), "Updated a lead");
assert.equal(activityLabel({ action: "receivables.invoice-issued" }), "Issued an invoice");
assert.equal(activityLabel({ action: "seo.audit-completed" }), "Seo audit completed", "unknown actions still read as words");
const audit = [{ action: "task.created" }, { action: "semantic.index-deferred" }, { action: "accounting.report-viewed" }, { action: "navigation.state_changed" }, { action: "customer-work.post", kind: "leads" }];
assert.deepEqual(visibleActivity(audit).map(activityLabel), ["Added a lead", "Added a task"], "internal events hidden, newest first");
console.log("home activity self-test passed (plain labels, internal events hidden)");
