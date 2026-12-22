import assert from "node:assert/strict";
import { test } from "node:test";
import { researchSource, researchSources } from "../apps/dashboard/src/plugins/customer-work/research-sources.js";

const fullCommit = /^[a-f0-9]{40}$/;

test("research sources expose pinned, honest compatibility and privacy guidance", () => {
  assert.deepEqual(researchSources.map((source) => source.id), ["agent-reach", "google-maps", "first-customer-finder", "lead-signal-scout", "yc-outreach"]);
  for (const source of researchSources) {
    assert.match(source.revision, fullCommit);
    assert.match(source.sourceUrl, new RegExp(`/tree/${source.revision}$`));
    assert.ok(source.setupUrl.includes(source.revision), `${source.id} setup must be pinned to the reviewed revision`);
    assert.ok(["live-connector", "file-import"].includes(source.mode));
    assert.ok(source.artifact.length > 0);
    assert.ok(source.license.length > 0);
    assert.ok(source.support.length > 0);
    assert.ok(source.dataHandling.length > 0);
  }
  assert.equal(researchSource("agent-reach").artifact, "schema 1 web-search JSON envelope");
  assert.match(researchSource("agent-reach").support, /separate install.*1\.6\.0/i);
  assert.match(researchSource("google-maps").license, /AGPL-3\.0.*commercial/i);
  assert.match(researchSource("yc-outreach").dataHandling, /ignores.*email/i);
  assert.equal(researchSource("missing"), null);
});
