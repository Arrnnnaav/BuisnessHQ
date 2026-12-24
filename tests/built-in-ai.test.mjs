import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { AiRuntime } from "../core/ai/ai-runtime.mjs";
import { BuiltInAi, SEARCH_MODEL, TEXT_MODEL, VOICE_MODEL } from "../core/ai/built-in-ai.mjs";
import { LocalEngine } from "../core/ai/local-engine.mjs";
import { ModelStore } from "../core/ai/model-store.mjs";

const pin = (id, name, content) => ({ id, name, revision: "abc", files: [[`${name}.gguf`, content.length, createHash("sha256").update(content).digest("hex")]] });
const setup = async (text = "TEXTMODEL") => {
  const root = await mkdtemp(join(tmpdir(), "bos-built-in-")); const launches = [];
  const engine = new LocalEngine({ executable: process.execPath, spawnImpl: (file, args, options) => { launches.push(args); return spawn(file, [resolve("tests/fixtures/fake-llama-server.mjs"), ...args], options); } });
  const files = { "t.gguf": text, "s.gguf": "SEARCH", "v.gguf": "VOICE", "p.gguf": "PROJ" }; const voice = pin("org/v", "v", "VOICE"); voice.files.push(pin("org/v", "p", "PROJ").files[0]);
  const builtIn = new BuiltInAi({ engine, root, models: { text: pin("org/t", "t", text), search: pin("org/s", "s", "SEARCH"), voice }, fetchImpl: async (url) => new Response(files[url.split("/").at(-1)]) });
  // Ollama is refused, so any answer below came from the built-in engine.
  const ai = new AiRuntime({ builtIn, fetchImpl: async () => { throw new Error("fetch failed"); } });
  return { root, launches, engine, builtIn, ai, done: async () => { await engine.stop(); await rm(root, { recursive: true, force: true }); } };
};
const route = { provider: "ollama" }; const messages = [{ role: "user", content: "hi" }];

test("the shipped AI models are pinned to a revision and fingerprint", () => {
  for (const model of [TEXT_MODEL, SEARCH_MODEL, VOICE_MODEL]) { assert.match(model.revision, /^[0-9a-f]{40}$/); assert.ok(model.files.every(([name, size, hash]) => /^[\w.-]+\.gguf$/.test(name) && size > 0 && /^[0-9a-f]{64}$/.test(hash))); }
});

test("built-in AI downloads, answers, searches, stops and is removed without Ollama", async () => {
  const { root, launches, engine, builtIn, ai, done } = await setup();
  try {
    assert.deepEqual([(await ai.status()).builtIn.supported, (await ai.status()).builtIn.ready], [true, false]);
    await assert.rejects(ai.generate({ route, messages }), /No AI is available/); assert.equal(launches.length, 0);
    await builtIn.pull();
    const status = await builtIn.status(); assert.equal(status.installed, true); assert.equal(status.bytes, status.totalBytes);
    const answers = await Promise.all([ai.generate({ route, messages }), ai.generate({ route, messages, structured: true })]);
    assert.deepEqual(answers.map((item) => JSON.parse(item.text)), [{ json: false, thinking: false }, { json: true, thinking: false }]);
    assert.deepEqual([answers[0].provider, answers[0].model, answers[0].usage], ["built-in", "t", { inputTokens: 3, outputTokens: 2 }]);
    assert.equal(launches.length, 1, "parallel questions share one process"); assert.equal(launches[0][launches[0].indexOf("--host") + 1], "127.0.0.1");
    assert.deepEqual(await ai.embed(["a", "bbb"]), [[1, 1], [3, 1]], "vectors keep the order of the texts");
    const url = `http://127.0.0.1:${launches[0][launches[0].indexOf("--port") + 1]}/v1/chat/completions`;
    assert.equal((await fetch(url, { method: "POST", body: "{}" })).status, 401, "other programs cannot use the engine");
    assert.equal(await builtIn.has("voice"), false, "voice is a separate choice"); await builtIn.stores.voice.pull();
    assert.equal(await builtIn.transcribe("UklGRg=="), "heard UklGRg=="); await builtIn.removeVoice(); assert.equal(await builtIn.has("voice"), false);
    assert.equal(engine.running.size, 2, "removing voice leaves answers running"); await builtIn.remove(); assert.equal(engine.running.size, 0); assert.equal(engine.children.size, 0);
    assert.equal(existsSync(join(root, "text/org/t")), false); assert.equal((await builtIn.status()).ready, false);
  } finally { await done(); }
});

test("a graphics failure falls back to the processor, and idle or closing engines stop", async () => {
  const { launches, engine, builtIn, ai, done } = await setup("BADGPU");
  try {
    await builtIn.pull(); engine.idleMs = 50;
    assert.equal((await ai.generate({ route, messages })).provider, "built-in");
    assert.equal(launches.length, 3); assert.ok(launches[0].includes("99")); assert.ok(launches[2].includes("none"));
    for (let tries = 0; engine.children.size && tries < 100; tries += 1) await new Promise((next) => setTimeout(next, 50));
    assert.equal(engine.children.size, 0, "idle engine gives its memory back");
    const hanging = assert.rejects(ai.generate({ route, messages: [{ role: "user", content: "hang" }] }));
    while (![...engine.running.values()].some((entry) => entry.active)) await new Promise((next) => setTimeout(next, 20));
    await [...engine.running.values()][0].ready; engine.close(); await hanging;
    await assert.rejects(ai.generate({ route, messages })); assert.equal(launches.length, 4, "nothing starts after closing");
  } finally { await done(); }
});

test("an interrupted model download continues, and a cancelled one leaves nothing", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-model-resume-")); const content = "0123456789"; const ranges = []; let cut = true;
  const fetchImpl = async (_url, { headers, signal }) => {
    ranges.push(headers.range); const from = Number(headers.range?.match(/\d+/)[0] ?? 0);
    if (cut === "hang") return new Response(new ReadableStream({ start(controller) { controller.enqueue(Buffer.from("01")); signal.addEventListener("abort", () => controller.error(signal.reason)); } }));
    return new Response(cut ? content.slice(from, 4) : content.slice(from), { status: from ? 206 : 200 });
  };
  try {
    const store = new ModelStore({ root, fetchImpl, model: pin("org/m", "m", content) });
    await assert.rejects(store.pull(), /continues where it stopped/); assert.equal((await store.status()).installed, false);
    cut = false; await store.pull(); assert.deepEqual(ranges, [undefined, "bytes=4-", "bytes=4-"], "it carries on by itself until a try gets no further"); assert.equal(readFileSync(join(root, "org/m/m.gguf"), "utf8"), content);
    await store.remove(); cut = "hang";
    const cancelled = assert.rejects(store.pull(), /cancelled/); while (!store.progress.bytes) await new Promise((next) => setTimeout(next, 10));
    await store.remove(); await cancelled; assert.equal(existsSync(join(root, "org/m")), false); assert.equal((await store.status()).downloading, false);
  } finally { await rm(root, { recursive: true, force: true }); }
});
