import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { createCheckpointProof, verifyCheckpointProof } from "../core/sync/checkpoint-proof.mjs";

test("checkpoint proof binds both devices, workspace, epoch and baseline hashes", () => {
  const key = randomBytes(32), meta = { version: 1, workspace: "owner", sender: "a", recipient: "b", epoch: 0, baseHash: "a".repeat(64), nextHash: "b".repeat(64) };
  const proof = createCheckpointProof(key, meta);
  assert.equal(verifyCheckpointProof(key, proof, meta), true);
  for (const changed of [{ epoch: 1 }, { sender: "c" }, { recipient: "c" }, { workspace: "other" }, { baseHash: "c".repeat(64) }, { nextHash: "c".repeat(64) }]) assert.throws(() => verifyCheckpointProof(key, proof, { ...meta, ...changed }), /does not match/);
  assert.throws(() => verifyCheckpointProof(randomBytes(32), proof, meta), /authentication/);
  assert.throws(() => verifyCheckpointProof(key, { ...proof, mac: "0".repeat(64) }, meta), /authentication/);
});
