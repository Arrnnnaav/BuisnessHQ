import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("ledger API authenticates, isolates owners, validates boundaries and audits mutations", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-ledger-api-"));
  const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let completed = false;
  let firstOwnerId;
  try {
    const origin = await new Promise((resolve, reject) => {
      let output = ""; const timer = setTimeout(() => reject(new Error("Server startup timeout")), 15000);
      child.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
      child.once("exit", () => { clearTimeout(timer); reject(new Error("Server exited before startup")); });
    });
    const call = async (path, { method = "GET", input, token } = {}) => {
      const response = await fetch(`${origin}${path}`, { method, headers: { ...(input ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}), signal: AbortSignal.timeout(10000) });
      return { status: response.status, data: await response.json() };
    };
    const register = async (email) => call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-ledger-password-2026" } });
    const first = await register("ledger-one@example.test"); const second = await register("ledger-two@example.test");
    firstOwnerId = first.data.user.id;
    const token = first.data.session.token; const otherToken = second.data.session.token;
    assert.equal((await call("/api/accounting/accounts")).status, 401);
    assert.equal((await call("/api/profile", { method: "PUT", token, input: { currency: "INR" } })).status, 200);
    assert.equal((await call("/api/profile", { method: "PUT", token: otherToken, input: { currency: "USD" } })).status, 200);
    const chart = [{ code: "1000", name: "Cash", type: "asset" }, { code: "4000", name: "Sales", type: "revenue" }];
    const initialized = await call("/api/accounting/ledger", { method: "POST", token, input: { accounts: chart } });
    assert.equal(initialized.status, 201); assert.equal(initialized.data.functionalCurrency, "INR");
    assert.deepEqual((await call("/api/accounting/accounts", { token: otherToken })).data, []);
    assert.equal((await call("/api/accounting/accounts?includeInactive=maybe", { token })).status, 400);
    const expense = await call("/api/accounting/accounts", { method: "POST", token, input: { code: "5000", name: "Supplies", type: "expense" } });
    assert.equal(expense.status, 201);
    assert.equal((await call(`/api/accounting/accounts/${expense.data.id}/status`, { method: "POST", token, input: { isActive: false } })).data.isActive, false);
    assert.equal((await call("/api/accounting/accounts?includeInactive=true", { token })).data.length, 3);
    const [cash, sales] = initialized.data.accounts;
    const journal = { accountingDate: "2026-11-26", description: "Counter sale", sourceReference: "pos:1", idempotencyKey: "pos:1", lines: [{ accountId: cash.id, side: "debit", amountMinor: 2500 }, { accountId: sales.id, side: "credit", amountMinor: 2500 }] };
    const posted = await call("/api/accounting/entries", { method: "POST", token, input: journal });
    assert.equal(posted.status, 201); assert.equal(posted.data.sequence, 1);
    assert.equal((await call("/api/accounting/entries", { method: "POST", token, input: journal })).data.id, posted.data.id);
    assert.equal((await call("/api/accounting/entries", { method: "POST", token: otherToken, input: journal })).status, 400);
    const page = await call("/api/accounting/entries?cursor=0&limit=1", { token });
    assert.equal(page.status, 200); assert.equal(page.data.data.length, 1);
    assert.equal((await call("/api/accounting/entries?limit=501", { token })).status, 400);
    const balance = await call("/api/accounting/trial-balance?through=2026-12-31", { token });
    assert.equal(balance.data.isBalanced, true); assert.equal(balance.data.totalDebitsMinor, 2500);
    const reversed = await call(`/api/accounting/entries/${posted.data.id}/reverse`, { method: "POST", token, input: { accountingDate: "2026-11-27", reason: "Refund", idempotencyKey: "pos:1:refund" } });
    assert.equal(reversed.status, 201); assert.equal(reversed.data.reversalOf, posted.data.id);
    const locked = await call("/api/accounting/periods/lock", { method: "POST", token, input: { from: "2026-11-01", to: "2026-11-30", reason: "Month closed" } });
    assert.equal(locked.status, 201);
    assert.equal((await call("/api/accounting/entries", { method: "POST", token, input: { ...journal, sourceReference: "pos:2", idempotencyKey: "pos:2" } })).status, 400);
    const integrity = await call("/api/accounting/integrity", { token });
    assert.equal(integrity.data.valid, true);
    const exported = await call("/api/workspace/export", { token });
    assert.equal(exported.data.data.accounting.functionalCurrency, "INR");
    assert.equal(exported.data.data.accounting.entries.length, 2);
    assert.equal(exported.data.data.accounting.integrity.valid, true);
    completed = true;
  } finally {
    if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); });
    const audit = completed ? (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line)) : [];
    await rm(root, { recursive: true, force: true });
    if (completed) for (const action of ["accounting.ledger-initialized", "accounting.journal-posted", "accounting.journal-reversed"]) assert.equal(audit.some((event) => event.action === action && event.ownerId === firstOwnerId), true);
  }
});
