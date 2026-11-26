import assert from "node:assert/strict";
import { CustomerWorkStore } from "../core/data/customer-work-store.mjs";
import { parseHarveyCsv } from "../integrations/harvey/import.mjs";

const csv = 'email,first_name,last_name,company_name,title,website,linkedin_url,industry,personalization,email_status,score,seniority,source,status,created_at\n' +
  'ada@example.com,Ada,Lovelace,"Example, Inc",,,,,"Said ""hello""",verified,9,,osm,new,2026-10-16\n' +
  'bad@example.com,Bad,Lead,Other,,,,,,invalid,1,,osm,new,2026-10-16\n';
assert.equal(parseHarveyCsv(csv)[0].company_name, "Example, Inc");
assert.equal(parseHarveyCsv(csv)[0].personalization, 'Said "hello"');
assert.throws(() => parseHarveyCsv("email,name\na,b"), /missing Harvey prospect columns/);
assert.throws(() => parseHarveyCsv(csv.replace('"Said ""hello"""', '"unclosed')), /Unclosed quote/);
assert.throws(() => parseHarveyCsv(csv.replace('"Example, Inc"', '"Example"unexpected')), /Invalid Harvey CSV quoting/);
assert.throws(() => parseHarveyCsv(csv.replace('"Example, Inc"', '"""unexpected')), /Invalid Harvey CSV quoting|Unclosed quote/);
const store = new CustomerWorkStore();
assert.deepEqual(await store.importHarvey("tenant-a", csv), { imported: 1, skipped: 1 });
assert.deepEqual(await store.importHarvey("tenant-a", csv), { imported: 0, skipped: 2 });
assert.equal(store.list("tenant-a", "contacts")[0].company, "Example, Inc");
assert.equal(store.list("tenant-b", "contacts").length, 0);
console.log("Harvey CSV import self-test passed");
