import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { VOICE_MODEL, VoiceModelStore } from "../core/ai/voice-model.mjs";

const dir = await mkdtemp(join(tmpdir(), "businessos-voice-"));
const good = Buffer.from("{\"ok\":true}");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const model = { id: "org/tiny", revision: "abc123", files: [["config.json", good.length, sha(good)], ["onnx/m.onnx", 4, sha(Buffer.from("ONNX"))]] };
const requested = [];
const serve = (overrides = {}) => async (url) => { requested.push(url); const name = url.split("/abc123/")[1]; return new Response(overrides[name] ?? (name === "config.json" ? good : Buffer.from("ONNX"))); };

try {
  // The shipped model is pinned to a commit and every file carries a fingerprint.
  assert.match(VOICE_MODEL.revision, /^[0-9a-f]{40}$/);
  assert.ok(VOICE_MODEL.files.every(([, size, hash]) => size > 0 && /^[0-9a-f]{64}$/.test(hash)));

  // Tampered bytes are refused and nothing is installed.
  const tampered = new VoiceModelStore({ root: dir, model, fetchImpl: serve({ "onnx/m.onnx": Buffer.from("EVIL") }) });
  await assert.rejects(tampered.pull(), /fingerprint/);
  assert.equal((await tampered.status()).installed, false);
  assert.match((await tampered.status()).error, /fingerprint/);
  assert.equal(await tampered.read("onnx/m.onnx"), null);

  // A clean pull downloads from the pinned revision, resumes past files already present,
  // and only listed files can be read back.
  requested.length = 0;
  const store = new VoiceModelStore({ root: dir, model, fetchImpl: serve() });
  await store.pull();
  assert.deepEqual(requested, ["https://huggingface.co/org/tiny/resolve/abc123/onnx/m.onnx"], "config.json was already verified, so only the missing file is fetched");
  assert.equal((await store.status()).installed, true);
  assert.deepEqual(await store.read("config.json"), good);
  assert.equal(await store.read("../../etc/passwd"), null);
  assert.equal(await store.read("vault.json"), null);

  await store.remove();
  assert.equal((await store.status()).installed, false);
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log("voice model self-test passed (pinned revision, fingerprints, resume, read boundary)");
