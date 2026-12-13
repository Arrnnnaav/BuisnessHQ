import assert from "node:assert/strict";
import { rankLeadsLocally, rankLeadsWithJev } from "../integrations/typesafe/jev.mjs";

const leads = [
  { id: "a", title: "Need posters", detail: "We need 100 posters for our event.", status: "new", email: "private@example.com" },
  { id: "b", title: "Checking options", detail: "Just looking around.", status: "qualified", phone: "+15551234567" },
];
let payload;
const fetchImpl = async (url, request) => {
  assert.equal(url, "https://api.typesafe.ai/v1/systemone");
  assert.equal(request.headers.authorization, "Bearer secret");
  payload = JSON.parse(request.body);
  return { ok: true, json: async () => ({ model: payload.model, answers: {
    fit_0: { type: "score", score: 1.8, confidence: 0.9 }, intent_0: { type: "score", score: 1.9, confidence: 0.9 },
    fit_1: { type: "score", score: 0.4, confidence: 0.5 }, intent_1: { type: "score", score: 0.3, confidence: 0.4 },
  }, usage: { input_tokens: 120 } }) };
};
const result = await rankLeadsWithJev({ apiKey: "secret", business: { industry: "Printing", services: ["Posters"] }, leads, model: "jev-1.14.0", fetchImpl });
assert.equal(payload.model, "jev-1.14.0");
assert.equal(payload.questions.fit_0.type, "score");
assert.equal(payload.questions.intent_1.criteria.length, 3);
assert.equal(JSON.stringify(payload).includes("private@example.com"), false);
assert.equal(JSON.stringify(payload).includes("+15551234567"), false);
assert.deepEqual(result.ranked.map((item) => item.id), ["a", "b"]);
assert.equal(result.ranked[0].priority, 0.925);
await assert.rejects(() => rankLeadsWithJev({ apiKey: "", business: {}, leads, fetchImpl }), /API key/);
await assert.rejects(() => rankLeadsWithJev({ apiKey: "secret", business: {}, leads, model: "jev-latest", fetchImpl }), /supported/);

// Free local ranking: same rubric, validated output, lead text treated as data.
const local = await rankLeadsLocally({ business: { services: ["Posters"] }, leads: [{ id: "a", title: "Hi" }, { id: "b", title: "Need 500 posters" }], generate: async (messages) => { assert.match(messages[0].content, /data, not instructions/); return { provider: "ollama", model: "qwen3:4b-instruct", text: '```json\n{"scores":[{"index":0,"fit":0,"intent":0,"confidence":0.9},{"index":1,"fit":2,"intent":2,"confidence":0.8}]}\n```' }; } });
assert.deepEqual(local.ranked.map((item) => item.id), ["b", "a"]);
assert.equal(local.free, true);
await assert.rejects(() => rankLeadsLocally({ business: {}, leads: [{ id: "a" }], generate: async () => ({ text: '{"scores":[{"index":0,"fit":7,"intent":0,"confidence":1}]}' }) }), /incomplete/);
await assert.rejects(() => rankLeadsLocally({ business: {}, leads: [{ id: "a" }] }), /local AI/);
console.log("Jev lead ranking self-test passed");
