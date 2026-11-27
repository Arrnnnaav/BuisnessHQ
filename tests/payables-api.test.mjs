import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("payables API records supplier bills, payments, aging and owner-isolated export", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-payables-api-"));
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
    const register = async (email) => call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-payables-password-2026" } });
    const first = await register("payables-one@example.test"); const second = await register("payables-two@example.test");
    ownerId = first.data.user.id; const token = first.data.session.token; const otherToken = second.data.session.token;
    assert.equal((await call("/api/payables/bills")).status, 401);
    assert.equal((await call("/api/profile", { method: "PUT", token, input: { currency: "INR" } })).status, 200);
    const chart = [{ code: "1000", name: "Bank", type: "asset" }, { code: "2000", name: "Accounts payable", type: "liability" }, { code: "5000", name: "Expenses", type: "expense" }];
    const initialized = await call("/api/accounting/ledger", { method: "POST", token, input: { accounts: chart } }); assert.equal(initialized.status, 201);
    const ids = Object.fromEntries(initialized.data.accounts.map((account) => [account.code, account.id]));
    const settings = { payableAccountId: ids["2000"], expenseAccountId: ids["5000"], settlementAccountId: ids["1000"] };
    assert.equal((await call("/api/payables/settings", { method: "PUT", token, input: settings })).status, 200);
    assert.equal((await call("/api/payables/settings", { token: otherToken })).data, null);
    const supplier = await call("/api/payables/suppliers", { method: "POST", token, input: { name: "Paper Supplier", gstin: "27AAPFU0939F1ZV", email: "supplier@example.test", paymentTermsDays: 30 } });
    assert.equal(supplier.status, 201); assert.equal((await call("/api/payables/suppliers", { token: otherToken })).data.length, 0);
    const billInput = { supplierId: supplier.data.id, invoiceReference: "PS-API-1", issueDate: "2026-11-01", dueDate: "2026-12-01", notes: "Paper", lines: [{ description: "Paper stock", amountMinor: 25000 }], idempotencyKey: "api:bill:1" };
    const bill = await call("/api/payables/bills", { method: "POST", token, input: billInput });
    assert.equal(bill.status, 201); assert.equal(bill.data.status, "unpaid"); assert.equal((await call(`/api/payables/bills/${bill.data.id}`, { token: otherToken })).status, 404);
    const payment = await call(`/api/payables/bills/${bill.data.id}/payments`, { method: "POST", token, input: { accountingDate: "2026-11-15", amountMinor: 10000, method: "bank", externalReference: "BANK-API-1", idempotencyKey: "api:payment:1" } });
    assert.equal(payment.status, 201); assert.equal(payment.data.status, "posted");
    assert.equal((await call(`/api/payables/bills/${bill.data.id}`, { token })).data.bill.outstandingMinor, 15000);
    assert.equal((await call("/api/payables/aging?asOf=2026-12-31", { token })).data.totalOutstandingMinor, 15000);
    const overdue = await call("/api/payables/overdue-tasks", { method: "POST", token, input: { asOf: "2026-12-31" } });
    const replay = await call("/api/payables/overdue-tasks", { method: "POST", token, input: { asOf: "2026-12-31" } });
    assert.equal(overdue.status, 200); assert.equal(overdue.data.tasks[0].id, replay.data.tasks[0].id);
    const reversed = await call(`/api/payables/payments/${payment.data.id}/reverse`, { method: "POST", token, input: { accountingDate: "2026-12-31", reason: "Wrong payment", idempotencyKey: "api:payment:1:reverse" } });
    assert.equal(reversed.data.reversal.status, "posted"); assert.equal((await call(`/api/payables/bills/${bill.data.id}`, { token })).data.bill.outstandingMinor, 25000);
    const exported = await call("/api/workspace/export", { token }); assert.equal(exported.data.data.payables.bills.length, 1); assert.equal(exported.data.data.payables.suppliers.length, 1);
    completed = true;
  } finally {
    if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); });
    const events = completed ? (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line)) : [];
    await rm(root, { recursive: true, force: true });
    if (completed) for (const action of ["payables.settings-configured", "payables.supplier-created", "payables.bill-recorded", "payables.payment-recorded", "payables.payment-reversed", "payables.overdue-tasks-created"]) assert.equal(events.some((event) => event.action === action && event.ownerId === ownerId), true);
  }
});
