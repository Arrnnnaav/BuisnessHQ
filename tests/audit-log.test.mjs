import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AuditLog } from "../core/runtime/audit-log.mjs";

test("caller-supplied chain fields cannot corrupt event integrity", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-audit-reserved-"));
  try {
    const file = join(root, "audit.jsonl");
    const audit = new AuditLog({ stateFile: file });
    const first = audit.record({ action: "first", hash: "caller value", previousHash: "caller link" });
    assert.equal(first.previousHash, null);
    assert.notEqual(first.hash, "caller value");
    const second = audit.record({ action: "second", hash: "other value", previousHash: "wrong link" });
    assert.equal(second.previousHash, first.hash);
    assert.equal(audit.integrity(), "consistent");
    assert.equal(new AuditLog({ stateFile: file }).integrity(), "consistent");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a failed append does not create a phantom event and stops further writes", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-audit-"));
  try {
    const file = join(root, "audit.jsonl");
    let fail = false;
    const audit = new AuditLog({ stateFile: file, append: (path, data) => { if (fail) throw new Error("disk unavailable"); appendFileSync(path, data); } });
    const first = audit.record({ action: "first" });
    fail = true;
    assert.throws(() => audit.record({ action: "not-saved" }), /disk unavailable/);
    assert.equal(audit.integrity(), "unavailable");
    assert.deepEqual(audit.list().map((entry) => entry.action), ["first"]);
    fail = false;
    assert.throws(() => audit.record({ action: "next" }), /restart and check/);
    const recovered = new AuditLog({ stateFile: file });
    const next = recovered.record({ action: "next" });
    assert.equal(next.previousHash, first.hash);
    const reopened = new AuditLog({ stateFile: file });
    assert.deepEqual(reopened.list(), [first, next]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a partial append preserves the original and records recovery on restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-audit-partial-"));
  try {
    const file = join(root, "audit.jsonl");
    const audit = new AuditLog({ stateFile: file, append: (path, data) => { appendFileSync(path, data.slice(0, 10)); throw new Error("partial write"); } });
    assert.throws(() => audit.record({ action: "interrupted" }), /partial write/);
    assert.throws(() => audit.record({ action: "later" }), /restart and check/);
    const original = await readFile(file, "utf8");
    const recovered = new AuditLog({ stateFile: file });
    assert.equal(recovered.list()[0].action, "audit.tail-recovered");
    assert.equal(recovered.list()[0].outcome, "incomplete-final-event");
    const archive = (await readdir(root)).find((name) => name.startsWith("audit.jsonl.recovery-"));
    assert.equal(await readFile(join(root, archive), "utf8"), original);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a complete final event without a newline is retained; earlier corruption fails closed", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-audit-tail-"));
  try {
    const file = join(root, "audit.jsonl");
    await writeFile(file, JSON.stringify({ action: "kept" }));
    const recovered = new AuditLog({ stateFile: file });
    assert.deepEqual(recovered.list().map((entry) => entry.action), ["kept", "audit.tail-recovered"]);
    assert.equal(recovered.list()[1].outcome, "missing-final-newline");
    await writeFile(file, "invalid\npartial");
    assert.throws(() => new AuditLog({ stateFile: file }), SyntaxError);
    assert.equal(await readFile(file, "utf8"), "invalid\npartial");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("detects altered events and broken links across restarts", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-audit-integrity-"));
  try {
    const file = join(root, "audit.jsonl");
    const audit = new AuditLog({ stateFile: file });
    const first = audit.record({ action: "first" });
    const second = audit.record({ action: "second" });
    assert.equal(new AuditLog({ stateFile: file }).integrity(), "consistent");
    await writeFile(file, `${JSON.stringify({ ...first, action: "altered" })}\n${JSON.stringify(second)}\n`);
    assert.equal(new AuditLog({ stateFile: file }).integrity(), "inconsistent");
    await writeFile(file, `${JSON.stringify(second)}\n`);
    assert.equal(new AuditLog({ stateFile: file }).integrity(), "inconsistent");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a live integrity check reads the file and detects changes or truncation", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-audit-live-"));
  try {
    const file = join(root, "audit.jsonl");
    const audit = new AuditLog({ stateFile: file });
    assert.equal(audit.integrity(), "consistent");
    audit.record({ action: "first" });
    const complete = await readFile(file, "utf8");
    assert.equal(audit.integrity(), "consistent");
    await writeFile(file, "");
    assert.equal(audit.integrity(), "inconsistent", "a valid but truncated chain differs from memory");
    await writeFile(file, "{broken\n");
    assert.equal(audit.integrity(), "inconsistent");
    await writeFile(file, complete);
    assert.equal(audit.integrity(), "consistent");
    await rm(file);
    assert.equal(audit.integrity(), "inconsistent");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("record inputs and listed events cannot mutate the log in memory", async () => {
  const root = await mkdtemp(join(tmpdir(), "businessos-audit-snapshot-"));
  try {
    const audit = new AuditLog({ stateFile: join(root, "audit.jsonl") });
    const input = { action: "first", details: { label: "original" } };
    audit.record(input);
    input.details.label = "changed input";
    const listed = audit.list();
    listed[0].details.label = "changed result";
    listed[0].hash = "changed hash";
    assert.equal(audit.list()[0].details.label, "original");
    assert.equal(audit.integrity(), "consistent");
    audit.record({ action: "second" });
    assert.equal(audit.integrity(), "consistent");
  } finally { await rm(root, { recursive: true, force: true }); }
});
