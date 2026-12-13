import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Run under India time: 20:52 UTC on 13 Dec is 02:22 IST on 14 Dec. A UTC-based default
// would put bills on the wrong day (a reviewer hit exactly this on Create Bill).
if (process.env.TZ !== "Asia/Kolkata") {
  const child = spawnSync(process.execPath, [process.argv[1]], { env: { ...process.env, TZ: "Asia/Kolkata" }, stdio: "inherit" });
  process.exit(child.status ?? 1);
}
const RealDate = Date;
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ["2026-12-13T20:52:00Z"])); } };
const { localDate } = await import("../apps/dashboard/src/core/local-date.js");
assert.equal(localDate(), "2026-12-14");
assert.equal(localDate(-1), "2026-12-13");
assert.equal(localDate(30), "2027-01-13");
globalThis.Date = RealDate;
console.log("local date self-test passed (IST early morning uses the local calendar day)");
