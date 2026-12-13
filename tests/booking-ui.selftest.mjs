import assert from "node:assert/strict";
import { groupSlotsByDay } from "../apps/dashboard/src/core/booking/group-slots.js";
import { pendingBookingRequests } from "../apps/dashboard/src/plugins/customer-work/booking-requests.js";
import { hasPublicHttpsOrigin } from "../apps/dashboard/src/plugins/customer-work/public-access.js";

const slots = [
  { id: "late", startAt: "2026-10-19T00:15:00Z" },
  { id: "early", startAt: "2026-10-18T23:30:00Z" },
];
assert.deepEqual(groupSlotsByDay(slots, "UTC").map((group) => group.slots.map((slot) => slot.id)), [["early"], ["late"]]);
assert.deepEqual(groupSlotsByDay(slots, "Asia/Kolkata").map((group) => group.slots.map((slot) => slot.id)), [["early", "late"]]);
assert.deepEqual(slots.map((slot) => slot.id), ["late", "early"], "grouping must not reorder the API response");
const appointments = [
  { id: "later", startAt: "2026-10-20T10:00:00Z", status: "planned", booking: { name: "A" } },
  { id: "manual", startAt: "2026-10-19T09:00:00Z", status: "planned" },
  { id: "confirmed", startAt: "2026-10-18T09:00:00Z", status: "confirmed", booking: { name: "B" } },
  { id: "earlier", startAt: "2026-10-19T10:00:00Z", status: "planned", booking: { name: "C" } },
];
assert.deepEqual(pendingBookingRequests(appointments).map((item) => item.id), ["earlier", "later"]);
assert.equal(appointments[0].id, "later", "booking queue must not reorder the API response");
assert.equal(hasPublicHttpsOrigin("http://127.0.0.1:49152"), false, "a desktop loopback link cannot be shared");
assert.equal(hasPublicHttpsOrigin("https://localhost:49152"), false);
assert.equal(hasPublicHttpsOrigin("https://[::1]:49152"), false);
assert.equal(hasPublicHttpsOrigin("http://booking.example.com"), false, "public booking requires HTTPS");
assert.equal(hasPublicHttpsOrigin("https://booking.example.com"), true);
console.log("booking UI self-test passed (local day grouping, chronological order, immutable input)");
