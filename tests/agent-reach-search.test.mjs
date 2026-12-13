import assert from "node:assert/strict";
import { test } from "node:test";
import { searchAgentReach, searchWithAudit, singleSearchGate } from "../integrations/agent-reach/search.mjs";

test("Agent Reach search uses bounded arguments and returns safe, reviewable links", async () => {
  let call;
  const runner = async (command, args, options) => {
    call = { command, args, options };
    return { stdout: JSON.stringify({ schema_version: 1, ok: true, items: [{ title: "Public result", url: "https://example.test/a", text: "A listing" }, { title: "Bad", url: "javascript:alert(1)" }] }) };
  };
  const result = await searchAgentReach("print shops in Jaipur", { runner });
  assert.deepEqual(call.args, ["web", "search", "print shops in Jaipur", "--limit", "5"]);
  assert.equal(call.options.shell, false);
  assert.deepEqual(result, [{ title: "Public result", url: "https://example.test/a", snippet: "A listing" }]);
});

test("research failure audit records a fixed category without search text or process details", async () => {
  const events = [];
  const audit = { record: (entry) => events.push(entry) };
  const failure = Object.assign(new Error("secret output"), { status: 503 });
  await assert.rejects(searchWithAudit("private search", "owner-1", audit, async () => { throw failure; }), /secret output/);
  assert.deepEqual(events, [{ action: "crm.research-search-unavailable", ownerId: "owner-1" }]);
  assert.doesNotMatch(JSON.stringify(events), /private search|secret output/);
  events.length = 0;
  await assert.rejects(searchWithAudit("bad", "owner-1", audit, async () => { throw Object.assign(new Error("bad input"), { status: 400 }); }));
  assert.equal(events.length, 0);
});

test("an unavailable event log does not mask the original search failure", async () => {
  const failure = Object.assign(new Error("Search is unavailable"), { status: 503 });
  const audit = { record: () => { throw new Error("private log path"); } };
  await assert.rejects(searchWithAudit("private query", "owner", audit, async () => { throw failure; }), (error) => error === failure);
});

test("Agent Reach rejects bad input and does not expose process errors", async () => {
  await assert.rejects(searchAgentReach("--help", { runner: async () => { throw Error("unreachable"); } }), /search query/i);
  await assert.rejects(searchAgentReach("test", { runner: async () => { throw Error("secret details"); } }), (error) => !error.message.includes("secret details") && /unavailable/i.test(error.message));
  await assert.rejects(searchAgentReach("test", { runner: async () => ({ stdout: "bad" }) }), /invalid response/i);
  await assert.rejects(searchAgentReach("test", { runner: async () => { throw Object.assign(new Error("private path"), { code: "ENOENT" }); } }), (error) => error.status === 503 && /not found.*restart/i.test(error.message) && !error.message.includes("private path"));
});

test("search keeps up to five distinct usable links after filtering invalid entries", async () => {
  const items = [
    ...Array.from({ length: 5 }, () => ({ url: "javascript:alert(1)" })),
    { url: "https://example.test/a", title: "First" },
    { url: "https://example.test/a", title: "Duplicate" },
    ...["b", "c", "d", "e", "f"].map((path) => ({ url: `https://example.test/${path}` })),
  ];
  const results = await searchAgentReach("shops", { runner: async () => ({ stdout: JSON.stringify({ schema_version: 1, ok: true, items }) }) });
  assert.deepEqual(results.map((item) => item.url), ["a", "b", "c", "d", "e"].map((path) => `https://example.test/${path}`));
});

test("search gate rejects overlapping work and releases after success or failure", async () => {
  const gate = singleSearchGate();
  let release;
  const first = gate(() => new Promise((resolve) => { release = resolve; }));
  await assert.rejects(gate(async () => "unexpected"), (error) => error.status === 429);
  release("finished");
  assert.equal(await first, "finished");
  await assert.rejects(gate(async () => { throw new Error("failed"); }), /failed/);
  assert.equal(await gate(async () => "available"), "available");
});
