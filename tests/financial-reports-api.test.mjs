import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("financial report API authenticates, isolates owners, exports CSV and never mutates journals", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-reports-api-"));
  const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let completed = false; let ownerId;
  try {
    const origin = await new Promise((resolve, reject) => { let output = ""; const timer = setTimeout(() => reject(new Error("Server startup timeout")), 15000); child.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } }); child.once("exit", () => { clearTimeout(timer); reject(new Error("Server exited before startup")); }); });
    const call = async (path, { method = "GET", input, token, text = false } = {}) => { const response = await fetch(`${origin}${path}`, { method, headers: { ...(input ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}), signal: AbortSignal.timeout(10000) }); return { status: response.status, contentType: response.headers.get("content-type"), disposition: response.headers.get("content-disposition"), data: text ? await response.text() : await response.json() }; };
    const register = async (email) => call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-report-password-2026" } });
    const first = await register("reports-one@example.test"); const second = await register("reports-two@example.test"); ownerId = first.data.user.id; const token = first.data.session.token; const otherToken = second.data.session.token;
    assert.equal((await call("/api/accounting/reports?from=2026-01-01&to=2026-12-31")).status, 401);
    assert.equal((await call("/api/profile", { method: "PUT", token, input: { currency: "INR" } })).status, 200);
    const initialized = await call("/api/accounting/ledger", { method: "POST", token, input: { accounts: [{ code: "1000", name: "Cash", type: "asset" }, { code: "3000", name: "Owner equity", type: "equity" }, { code: "4000", name: "Sales", type: "revenue" }] } });
    const byCode = Object.fromEntries(initialized.data.accounts.map((account) => [account.code, account.id]));
    for (const journal of [
      { accountingDate: "2025-12-31", description: "Opening", sourceReference: "test:opening", idempotencyKey: "test:opening", lines: [{ accountId: byCode[1000], side: "debit", amountMinor: 100000 }, { accountId: byCode[3000], side: "credit", amountMinor: 100000 }] },
      { accountingDate: "2026-04-01", description: "Sale", sourceReference: "test:sale", idempotencyKey: "test:sale", lines: [{ accountId: byCode[1000], side: "debit", amountMinor: 25000 }, { accountId: byCode[4000], side: "credit", amountMinor: 25000 }] },
    ]) assert.equal((await call("/api/accounting/entries", { method: "POST", token, input: journal })).status, 201);
    const before = await call("/api/accounting/entries?limit=100", { token });
    const report = await call("/api/accounting/reports?from=2026-01-01&to=2026-12-31", { token });
    assert.equal(report.status, 200); assert.equal(report.data.profitAndLoss.netProfitMinor, 25000); assert.equal(report.data.balanceSheet.isBalanced, true);
    assert.equal((await call("/api/accounting/reports?from=2026-01-01&to=2026-12-31", { token: otherToken })).status, 409);
    assert.equal((await call("/api/accounting/reports?from=bad&to=2026-12-31", { token })).status, 400);
    const exported = await call("/api/accounting/reports/export?type=profit-and-loss&from=2026-01-01&to=2026-12-31", { token, text: true });
    assert.equal(exported.status, 200); assert.match(exported.contentType, /^text\/csv/); assert.match(exported.disposition, /^attachment;/); assert.match(exported.data, /Net profit or loss,250\.00/);
    assert.equal((await call("/api/accounting/reports/export?type=unknown&from=2026-01-01&to=2026-12-31", { token })).status, 400);
    const after = await call("/api/accounting/entries?limit=100", { token }); assert.equal(after.data.data.length, before.data.data.length);
    completed = true;
  } finally {
    if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); });
    const events = completed ? (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line)) : [];
    await rm(root, { recursive: true, force: true });
    if (completed) for (const action of ["accounting.report-viewed", "accounting.report-exported"]) assert.equal(events.some((event) => event.action === action && event.ownerId === ownerId), true);
  }
});
