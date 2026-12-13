import assert from "node:assert/strict";
import { test } from "node:test";
import { followUpWindow, localCalendarDate, localDateToInstant } from "../apps/dashboard/src/plugins/customer-work/follow-up-date.js";

test("follow-up dates remain upcoming throughout the selected local day", () => {
  const now = new Date(2026, 10, 5, 23, 30);
  assert.equal(followUpWindow(new Date(2026, 10, 5, 0, 1).toISOString(), now), "upcoming");
  assert.equal(followUpWindow(new Date(2026, 10, 4, 23, 59).toISOString(), now), "overdue");
  assert.equal(followUpWindow(new Date(2026, 10, 12, 23, 59).toISOString(), now), "upcoming");
  assert.equal(followUpWindow(new Date(2026, 10, 13, 0, 1).toISOString(), now), "later");
  assert.equal(followUpWindow(null, now), "unplanned");
});

test("date selected in the form survives conversion back to local date", () => {
  assert.equal(localCalendarDate(localDateToInstant("2026-11-05")), "2026-11-05");
  assert.equal(localDateToInstant(""), null);
  assert.equal(localCalendarDate("2026-11-05"), "2026-11-05");
  assert.equal(followUpWindow("2026-11-05", new Date(2026, 10, 5, 23, 30)), "upcoming");
});

test("follow-ups use the saved business day across time zones and DST", () => {
  assert.equal(followUpWindow("2026-12-01", new Date("2026-12-02T04:59:00Z"), "America/New_York"), "upcoming");
  assert.equal(followUpWindow("2026-12-01", new Date("2026-12-02T05:01:00Z"), "America/New_York"), "overdue");
  assert.equal(followUpWindow("2026-03-15", new Date("2026-03-08T17:00:00Z"), "America/New_York"), "upcoming");
  assert.equal(followUpWindow("2026-03-16", new Date("2026-03-08T17:00:00Z"), "America/New_York"), "later");
  assert.equal(followUpWindow("2026-12-02", new Date("2026-12-01T19:00:00Z"), "Asia/Kolkata"), "upcoming");
});
