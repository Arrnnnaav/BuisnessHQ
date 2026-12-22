import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("receivables API converts accepted quotes, settles invoices and isolates owners", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-receivables-api-"));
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
    const register = async (email) => call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-receivables-password-2026" } });
    const first = await register("receivables-one@example.test"); const second = await register("receivables-two@example.test");
    ownerId = first.data.user.id; const token = first.data.session.token; const otherToken = second.data.session.token;
    assert.equal((await call("/api/receivables/invoices")).status, 401);
    for (const app of ["crm", "quotations"]) assert.equal((await call(`/api/apps/${app}/install`, { method: "POST", input: {}, token })).status, 201);
    assert.equal((await call("/api/profile", { method: "PUT", token, input: { currency: "INR", legalName: "Seller Ltd" } })).status, 200);
    const chart = [{ code: "1100", name: "Accounts receivable", type: "asset" }, { code: "1000", name: "Cash", type: "asset" }, { code: "4000", name: "Sales", type: "revenue" }];
    const initialized = await call("/api/accounting/ledger", { method: "POST", token, input: { accounts: chart } }); assert.equal(initialized.status, 201);
    const byCode = Object.fromEntries(initialized.data.accounts.map((account) => [account.code, account.id]));
    const settings = { receivableAccountId: byCode["1100"], revenueAccountId: byCode["4000"], settlementAccountId: byCode["1000"] };
    assert.equal((await call("/api/receivables/settings", { method: "PUT", token, input: settings })).status, 200);
    assert.equal((await call("/api/receivables/settings", { token: otherToken })).data, null);
    const contact = await call("/api/customer-work/contacts", { method: "POST", token, input: { name: "Buyer", email: "buyer@example.test" } });
    const quote = await call("/api/customer-work/quotes", { method: "POST", token, input: { title: "Website", contactId: contact.data.id, currency: "INR", lines: [{ description: "Implementation", quantity: 1, unitPrice: "250" }] } });
    const profile = (await call("/api/state", { token })).data.profile;
    const expectedSeller = Object.fromEntries(["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"].map((key) => [key, String(profile[key] ?? "").trim()]));
    const expectedCustomer = Object.fromEntries(["name", "company", "email", "phone"].map((key) => [key, contact.data[key]]));
    const approved = await call(`/api/customer-work/quotes/${quote.data.id}/decision`, { method: "POST", token, input: { revision: 1, status: "approved", expectedSeller, expectedCustomer } }); assert.equal(approved.status, 200);
    const accepted = await call(`/api/customer-work/quotes/${quote.data.id}/decision`, { method: "POST", token, input: { revision: 2, status: "accepted", acceptanceNote: "Customer email" } }); assert.equal(accepted.status, 200);
    const issueInput = { issueDate: "2026-11-27", dueDate: "2026-12-27", idempotencyKey: "api:invoice:1" };
    const issued = await call(`/api/receivables/invoices/from-quote/${quote.data.id}`, { method: "POST", token, input: issueInput });
    assert.equal(issued.status, 201); assert.equal(issued.data.number, "INV-2026-000001"); assert.equal(issued.data.totalMinor, 25000);
    assert.equal((await call(`/api/receivables/invoices/from-quote/${quote.data.id}`, { method: "POST", token, input: issueInput })).data.id, issued.data.id);
    assert.equal((await call(`/api/receivables/invoices/${issued.data.id}`, { token: otherToken })).status, 404);
    assert.equal((await call(`/api/receivables/invoices/${issued.data.id}/print`, { token: otherToken })).status, 404);
    const payment = await call(`/api/receivables/invoices/${issued.data.id}/payments`, { method: "POST", token, input: { accountingDate: "2026-11-28", amountMinor: 10000, method: "bank", externalReference: "BANK-API-1", idempotencyKey: "api:payment:1" } });
    assert.equal(payment.status, 201); assert.equal(payment.data.status, "posted");
    const credit = await call(`/api/receivables/invoices/${issued.data.id}/credits`, { method: "POST", token, input: { accountingDate: "2026-11-29", amountMinor: 5000, reason: "Scope reduced", idempotencyKey: "api:credit:1" } });
    assert.equal(credit.status, 201); assert.equal(credit.data.number, "CN-2026-000001");
    const detail = await call(`/api/receivables/invoices/${issued.data.id}`, { token });
    assert.equal(detail.data.invoice.outstandingMinor, 10000); assert.equal(detail.data.payments.length, 1); assert.equal(detail.data.credits.length, 1);
    const printable = await fetch(`${origin}/api/receivables/invoices/${issued.data.id}/print`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) });
    assert.equal(printable.status, 200); assert.match(printable.headers.get("content-type"), /^text\/html/); assert.match(await printable.text(), /Amount due/);
    assert.equal((await call("/api/receivables/aging?asOf=2026-12-31", { token })).data.totalOutstandingMinor, 10000);
    const overdue = await call("/api/receivables/overdue-tasks", { method: "POST", token, input: { asOf: "2026-12-31" } });
    const overdueReplay = await call("/api/receivables/overdue-tasks", { method: "POST", token, input: { asOf: "2026-12-31" } });
    assert.equal(overdue.status, 200); assert.equal(overdue.data.tasks[0].id, overdueReplay.data.tasks[0].id);
    assert.equal((await call("/api/tasks", { token })).data.filter((task) => task.source === "receivables").length, 1);
    assert.equal((await call("/api/receivables/invoices?limit=501", { token })).status, 400);
    const reversedPayment = await call(`/api/receivables/invoices/${issued.data.id}/payments/${payment.data.id}/reverse`, { method: "POST", token, input: { accountingDate: "2026-12-31", reason: "Bank receipt entered in error", idempotencyKey: "api:payment:1:reverse" } });
    const reversedCredit = await call(`/api/receivables/invoices/${issued.data.id}/credits/${credit.data.id}/reverse`, { method: "POST", token, input: { accountingDate: "2026-12-31", reason: "Credit entered in error", idempotencyKey: "api:credit:1:reverse" } });
    assert.equal(reversedPayment.data.reversal.status, "posted"); assert.equal(reversedCredit.data.reversal.status, "posted");
    assert.equal((await call(`/api/receivables/invoices/${issued.data.id}`, { token })).data.invoice.outstandingMinor, 25000);
    const exported = await call("/api/workspace/export", { token });
    assert.equal(exported.data.data.receivables.invoices.length, 1); assert.equal(exported.data.data.receivables.payments.length, 1);
    completed = true;
  } finally {
    if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); });
    const events = completed ? (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line)) : [];
    await rm(root, { recursive: true, force: true });
    if (completed) for (const action of ["receivables.settings-configured", "receivables.invoice-issued", "receivables.payment-recorded", "receivables.credit-issued", "receivables.payment-reversed", "receivables.credit-reversed", "receivables.invoice-printed", "receivables.overdue-tasks-created"]) assert.equal(events.some((event) => event.action === action && event.ownerId === ownerId), true);
  }
});
