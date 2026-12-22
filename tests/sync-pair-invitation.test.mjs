import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { openPairInvitation, sealPairInvitation } from "../core/sync/pair-invitation.mjs";

test("passphrase-protected invitation binds devices, workspace and shared baseline", async () => {
  const key = randomBytes(32), password = "synthetic pairing passphrase", metadata = { workspace: "owner", sender: "a", recipient: "b", baseHash: "a".repeat(64), challenge: "c".repeat(64), expiresAt: Date.now() + 60_000 };
  const invitation = await sealPairInvitation({ password, ...metadata, key });
  assert.equal(JSON.stringify(invitation).includes(key.toString("hex")), false);
  assert.deepEqual(await openPairInvitation({ password, invitation, expected: metadata }), key);
  await assert.rejects(openPairInvitation({ password: "wrong pairing passphrase", invitation, expected: metadata }), /authentication/);
  await assert.rejects(openPairInvitation({ password, invitation, expected: { ...metadata, recipient: "c" } }), /does not match/);
  await assert.rejects(openPairInvitation({ password, invitation, expected: { ...metadata, baseHash: "b".repeat(64) } }), /does not match/);
  await assert.rejects(openPairInvitation({ password, invitation, expected: { ...metadata, challenge: "d".repeat(64) } }), /does not match/);
  const changed = Buffer.from(invitation.ciphertext, "base64"); changed[0] ^= 1;
  await assert.rejects(openPairInvitation({ password, invitation: { ...invitation, ciphertext: changed.toString("base64") }, expected: metadata }), /authentication/);
  await assert.rejects(sealPairInvitation({ password: "short", ...metadata, key }), /passphrase/);
  await assert.rejects(sealPairInvitation({ password, ...metadata, expiresAt: Date.now() - 1, key }), /expired/);
});
