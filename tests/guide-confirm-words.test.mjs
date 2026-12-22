import assert from "node:assert/strict";
import test from "node:test";
import { NO, YES } from "../apps/dashboard/src/core/guide/confirm-words.js";

// A pending confirm-tier action (install an app, add a task) runs on a spoken "yes".
// Anything that is more than a yes is a new question and must not approve it.
test("only a whole-message yes or no answers a pending confirmation", () => {
  for (const yes of ["yes", "Yes.", "ok", "okay!", "sure", "go ahead", "do it", "yes please", "yes, go ahead"]) assert.equal(YES.test(yes), true, yes);
  for (const notYes of ["okay, how do I record a supplier bill?", "sure, but what does it cost?", "yes and also open invoices", "ok google", "yesterday's invoices"]) assert.equal(YES.test(notYes), false, notYes);
  for (const no of ["no", "No thanks", "cancel", "never mind", "stop."]) assert.equal(NO.test(no), true, no);
  assert.equal(NO.test("no, open settings instead"), false);
});
