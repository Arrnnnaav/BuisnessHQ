import assert from "node:assert/strict";
import { homeMetrics } from "../apps/dashboard/src/core/home/home-metrics.js";

const now = new Date("2026-10-17T12:00:00");
const leads = [
  { createdAt: "2026-10-17T09:00:00", source: "website", status: "new", dueAt: "2026-10-16T12:00:00" },
  { createdAt: "2026-10-14T09:00:00", source: "referral", status: "won", dueAt: "2026-10-16T12:00:00" },
  { createdAt: "2026-10-10T09:00:00", source: "website", status: "new" },
  { createdAt: "invalid", source: "phone", status: "new" },
];
const tasks = [{ completedAt: "2026-10-17T10:00:00" }, { completedAt: "2026-10-09T10:00:00" }];
const result = homeMetrics(leads, tasks, now);
assert.deepEqual(result.leads, { current: 2, previous: 1 });
assert.deepEqual(result.completed, { current: 1, previous: 1 });
assert.equal(result.days.at(-1).current, 1);
assert.equal(result.days[0].previous, 0);
assert.equal(result.overdue, 1);
assert.equal(homeMetrics([{ status: "new", dueAt: "2026-10-17T00:01:00" }, { status: "new", dueAt: "2026-10-16T23:59:00", followUpDate: "2026-10-17" }], [], now).overdue, 0, "today's follow-ups do not become overdue during the day");
assert.deepEqual(result.sources[0], ["website", 2]);
const manySources = homeMetrics(["website", "website", "referral", "ads", "phone", "partner", "walk_in"].map((source) => ({ source })), [], now).sources;
assert.deepEqual(manySources.at(-1), ["other_sources", 2]);
assert.equal(manySources.reduce((sum, [, count]) => sum + count, 0), 7);
assert.deepEqual(homeMetrics([], [], now).leads, { current: 0, previous: 0 });
const dueTasks = [
  { status: "open", dueDate: "2026-12-01", dueAt: "2026-12-02T07:59:59Z" },
  { status: "open", dueAt: "2026-12-02T04:30:00Z" },
  { status: "done", dueAt: "2026-12-01T00:00:00Z" },
];
assert.equal(homeMetrics([], dueTasks, new Date("2026-12-02T04:59:00Z"), "America/New_York").tasksOverdue, 1);
assert.equal(homeMetrics([], dueTasks, new Date("2026-12-02T05:01:00Z"), "America/New_York").tasksOverdue, 2);
const zoned = homeMetrics([
  { createdAt: "2026-12-02T04:30:00Z" },
  { createdAt: "2026-12-02T05:00:00Z" },
  { createdAt: "2026-12-02T06:00:00Z" },
], [{ completedAt: "2026-12-02T05:00:00Z" }], new Date("2026-12-02T05:15:00Z"), "America/New_York");
assert.equal(zoned.days.at(-1).day, "2026-12-02");
assert.equal(zoned.days.at(-1).current, 1, "business-day chart excludes the preceding day and future events");
assert.equal(zoned.days.at(-2).current, 1);
assert.deepEqual(zoned.completed, { current: 1, previous: 0 });
console.log("home metrics self-test passed");
