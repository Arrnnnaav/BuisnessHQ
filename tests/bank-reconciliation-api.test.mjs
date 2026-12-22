import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("bank reconciliation API imports, matches, adjusts, completes and stays owner-isolated", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-bankrec-api-"));
  const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let completed = false; let ownerId;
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
    const register = async (email) => call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-bankrec-password-2026" } });
    const first = await register("bank-one@example.test"); const second = await register("bank-two@example.test");
    ownerId = first.data.user.id; const token = first.data.session.token; const otherToken = second.data.session.token;
    assert.equal((await call("/api/bank-reconciliation/statements")).status, 401);
    assert.equal((await call("/api/profile", { method: "PUT", token, input: { currency: "INR" } })).status, 200);
    const chart = [{ code: "1000", name: "Bank", type: "asset" }, { code: "4000", name: "Sales", type: "revenue" }, { code: "5100", name: "Bank charges", type: "expense" }];
    const initialized = await call("/api/accounting/ledger", { method: "POST", token, input: { accounts: chart } }); assert.equal(initialized.status, 201);
    const ids = Object.fromEntries(initialized.data.accounts.map((account) => [account.code, account.id]));
    const sale = await call("/api/accounting/entries", { method: "POST", token, input: { accountingDate: "2026-11-02", description: "Cash sale banked", sourceReference: "sale-1", idempotencyKey: "sale-1", lines: [{ accountId: ids["1000"], side: "debit", amountMinor: 250000 }, { accountId: ids["4000"], side: "credit", amountMinor: 250000 }] } });
    assert.equal(sale.status, 201);

    const csv = "Date,Description,Amount\n2026-11-03,Deposit,2500.00\n2026-11-30,Account fee,-50.00";
    const imported = await call("/api/bank-reconciliation/statements", { method: "POST", token, input: { bankAccountId: ids["1000"], csv, dateFormat: "YMD", openingBalanceMinor: 0, closingBalanceMinor: 245000 } });
    assert.equal(imported.status, 201);
    const statementId = imported.data.id; const [deposit, fee] = imported.data.lines;
    assert.equal((await call("/api/bank-reconciliation/statements", { method: "POST", token, input: { bankAccountId: ids["1000"], csv, dateFormat: "YMD", openingBalanceMinor: 0, closingBalanceMinor: 245000 } })).status, 409);
    assert.equal((await call(`/api/bank-reconciliation/statements/${statementId}`, { token: otherToken })).status, 404);
    assert.deepEqual((await call("/api/bank-reconciliation/statements", { token: otherToken })).data, []);

    const detail = await call(`/api/bank-reconciliation/statements/${statementId}`, { token });
    assert.deepEqual(detail.data.suggestions.map((item) => [item.lineId, item.entryId]), [[deposit.id, sale.data.id]]);
    assert.equal((await call(`/api/bank-reconciliation/statements/${statementId}/complete`, { method: "POST", token })).status, 409);
    assert.equal((await call(`/api/bank-reconciliation/statements/${statementId}/lines/${deposit.id}/match`, { method: "POST", token, input: { entryId: sale.data.id } })).status, 200);
    const adjusted = await call(`/api/bank-reconciliation/statements/${statementId}/lines/${fee.id}/adjustment`, { method: "POST", token, input: { counterAccountId: ids["5100"] } });
    assert.equal(adjusted.status, 201);
    const done = await call(`/api/bank-reconciliation/statements/${statementId}/complete`, { method: "POST", token });
    assert.equal(done.status, 200); assert.equal(done.data.receipt.differenceMinor, 0);
    assert.equal((await call(`/api/bank-reconciliation/statements/${statementId}/lines/${deposit.id}/unmatch`, { method: "POST", token })).status, 409);

    const exported = await call("/api/workspace/export", { token });
    assert.equal(exported.data.data.bankReconciliation[0].status, "reconciled");
    completed = true;
  } finally {
    if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); });
    const events = completed ? (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line)) : [];
    await rm(root, { recursive: true, force: true });
    if (completed) for (const action of ["bank-reconciliation.statement-imported", "bank-reconciliation.line-matched", "bank-reconciliation.adjustment-posted", "bank-reconciliation.completed"]) assert.equal(events.some((event) => event.action === action && event.ownerId === ownerId), true, action);
  }
});
