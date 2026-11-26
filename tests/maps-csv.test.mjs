import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMapsCsv } from "../apps/dashboard/src/plugins/customer-work/maps-csv.js";

test("maps CSV creates reviewable candidates without assuming a website or checked date", () => {
  const rows = parseMapsCsv('title,phone,emails,website,category,address,review_rating,review_count\n"Example, Shop",123,a@example.test,https://example.test,Printer,"Main St, Jaipur",4.5,10\nNo Site,,,,Cafe,,,' );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "Example, Shop");
  assert.equal(rows[0].sourceUrl, "https://example.test/");
  assert.equal(rows[0].email, "", "scraped email is not treated as verified");
  assert.equal(rows[0].observedOn, "");
  assert.equal(rows[1].sourceUrl, "");
  const bare = parseMapsCsv("title,website\nRoaster,example.com\nUnsafe,javascript:alert(1)\nCredentials,user:pass@example.com\nInsecure,http://example.com");
  assert.equal(bare[0].sourceUrl, "https://example.com/");
  assert.deepEqual(bare.slice(1).map((item) => item.sourceUrl), ["", "", ""]);
});

test("maps CSV rejects unrelated, malformed and overlarge files", () => {
  assert.throws(() => parseMapsCsv("name,other\na,b"), /title/);
  assert.throws(() => parseMapsCsv('title,website\n"unfinished,https://example.test'), /quote/i);
  assert.throws(() => parseMapsCsv(`title\n${"x".repeat(1000000)}`), /1 MB/);
});

test("full Maps CSV offers the place listing for owner review, including when no website exists", () => {
  const rows = parseMapsCsv("title,website,place_id,category,address\nNo Site,,ChIJ-abc_123,Printer,Jaipur\nHas Site,https://example.test,ChIJ-xyz_456,Cafe,Delhi\nBad,https://example.test,invalid&extra=1,,");
  const first = new URL(rows[0].sourceUrl);
  assert.equal(first.origin + first.pathname, "https://www.google.com/maps/search/");
  assert.equal(first.searchParams.get("api"), "1");
  assert.equal(first.searchParams.get("query"), "No Site");
  assert.equal(first.searchParams.get("query_place_id"), "ChIJ-abc_123");
  assert.match(rows[1].sourceUrl, /query_place_id=ChIJ-xyz_456/);
  assert.equal(rows[2].sourceUrl, "https://example.test/");
  assert.equal(rows[0].observedOn, "", "a generated listing link is not evidence of review");
});
