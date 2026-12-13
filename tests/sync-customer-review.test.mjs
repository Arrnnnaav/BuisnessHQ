import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewCustomerWork, resolveReviewedCustomerWork } from "../core/sync/customer-work-review.mjs";

test("customer review is bound to the packet, baseline, local data and prior choices", () => {
  const a = { id: "a", tenantId: "owner", kind: "contacts", email: "a@example.test" };
  const lead = { id: "l", tenantId: "owner", kind: "leads", contactId: "a" };
  const input = { tenantId: "owner", base: [a], local: [], remote: [a, lead], packetHash: "a".repeat(64) };
  const preview = reviewCustomerWork(input);
  assert.equal(preview.merged, null);
  const relationshipChoices = [{ id: "a", side: "remote" }, { id: "l", side: "remote" }];
  assert.deepEqual(resolveReviewedCustomerWork({ ...input, reviewToken: preview.reviewToken, relationshipChoices }).merged.map((record) => record.id), ["a", "l"]);
  for (const changed of [{ local: [a] }, { remote: [a] }, { base: [] }, { packetHash: "b".repeat(64) }]) {
    assert.throws(() => resolveReviewedCustomerWork({ ...input, ...changed, reviewToken: preview.reviewToken, relationshipChoices }), (error) => error.code === "SYNC_STALE");
  }
  assert.throws(() => reviewCustomerWork({ ...input, packetHash: "invalid" }), /packet hash/);
});

test("a different first-stage choice requires a new review", () => {
  const base = { id: "a", tenantId: "owner", kind: "contacts", email: "a@example.test" };
  const input = { tenantId: "owner", base: [base], local: [{ ...base, email: "left@example.test" }], remote: [{ ...base, email: "right@example.test" }], packetHash: "c".repeat(64), choices: [{ id: "a", side: "local" }] };
  const review = reviewCustomerWork(input);
  assert.throws(() => resolveReviewedCustomerWork({ ...input, choices: [{ id: "a", side: "remote" }], reviewToken: review.reviewToken }), (error) => error.code === "SYNC_STALE");
});
