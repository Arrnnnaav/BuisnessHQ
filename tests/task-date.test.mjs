import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTaskDate } from "../apps/dashboard/src/core/tasks/task-date.js";

test("a chosen calendar date is formatted independently of the instant", () => {
  const task = { dueDate: "2026-11-06", dueAt: "2026-11-07T07:59:59Z" };
  assert.equal(formatTaskDate(task, { year: "numeric", month: "2-digit", day: "2-digit" }), new Intl.DateTimeFormat(undefined, { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" }).format(new Date("2026-11-06T00:00:00Z")));
  assert.equal(formatTaskDate({ dueAt: "bad" }), "Date unavailable");
});
