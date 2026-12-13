import assert from "node:assert/strict";
import { test } from "node:test";
import { appointmentChoices, appointmentInstant, localAppointmentTime } from "../apps/dashboard/src/plugins/customer-work/appointment-time.js";

test("appointment input rejects skipped local times and preserves an unchanged repeated time", () => {
  process.env.TZ = "America/New_York";
  assert.throws(() => appointmentInstant("2026-03-08T02:30"), /does not exist/i);
  assert.equal(appointmentInstant("2026-03-08T03:30"), "2026-03-08T07:30:00.000Z");
  assert.deepEqual(appointmentChoices("2026-11-01T01:30"), ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]);
  assert.throws(() => appointmentInstant("2026-11-01T01:30"), /choose which/i);
  assert.equal(appointmentInstant("2026-11-01T01:30", null, "2026-11-01T06:30:00.000Z"), "2026-11-01T06:30:00.000Z");
  assert.throws(() => appointmentInstant("2026-11-01T01:30", null, "2026-11-01T07:30:00.000Z"), /choose which/i);
  const laterOccurrence = "2026-11-01T06:30:00.000Z";
  assert.equal(localAppointmentTime(laterOccurrence), "2026-11-01T01:30");
  assert.equal(appointmentInstant("2026-11-01T01:30", laterOccurrence), laterOccurrence);
});

test("repeated half-hour transitions offer both choices", () => {
  process.env.TZ = "Australia/Lord_Howe";
  assert.deepEqual(appointmentChoices("2026-04-05T01:45"), ["2026-04-04T14:45:00.000Z", "2026-04-04T15:15:00.000Z"]);
});

test("a saved business time zone is independent of the computer zone", () => {
  process.env.TZ = "America/Los_Angeles";
  assert.equal(localAppointmentTime("2026-12-02T15:00:00.000Z", "America/New_York"), "2026-12-02T10:00");
  assert.equal(appointmentInstant("2026-12-02T10:00", null, null, "America/New_York"), "2026-12-02T15:00:00.000Z");
  assert.deepEqual(appointmentChoices("2026-11-01T01:30", "America/New_York"), ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]);
  assert.throws(() => appointmentInstant("2026-03-08T02:30", null, null, "America/New_York"), /does not exist/i);
});
