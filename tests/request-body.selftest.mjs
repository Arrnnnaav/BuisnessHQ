import assert from "node:assert/strict";
import { parseJsonBody, readLimitedBody } from "../apps/request-body.mjs";

async function* chunks(...values) { for (const value of values) yield Buffer.from(value); }

assert.deepEqual(await parseJsonBody(chunks('{"ok":', 'true}')), { ok: true });
assert.equal(await readLimitedBody(chunks('😀')), '😀');
await assert.rejects(() => readLimitedBody(chunks('😀'), 3), /Request body is too large/);
assert.deepEqual(await parseJsonBody(chunks('{"name":"😀"}'), 18), { name: '😀' });
await assert.rejects(() => parseJsonBody(chunks('{"name":"😀"}'), 14), /Request body is too large/);
await assert.rejects(() => parseJsonBody(chunks('{bad')), /valid JSON/);
console.log('request body checks passed');
