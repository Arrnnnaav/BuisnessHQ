import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("India billing API authenticates, isolates, issues, prints and exports a recorded sale", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-india-billing-api-")); const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  try {
    const origin = await new Promise((resolve, reject) => { let output = ""; const timer = setTimeout(() => reject(new Error("Server startup timeout")), 15000); child.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } }); child.once("exit", () => reject(new Error("Server exited"))); });
    const call = async (path, { method = "GET", input, token, text = false } = {}) => { const response = await fetch(`${origin}${path}`, { method, headers: { ...(input ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}) }); return { status: response.status, data: text ? await response.text() : await response.json() }; };
    const register = async (email) => call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-india-billing-2026" } }); const first = await register("bill-one@example.test"), second = await register("bill-two@example.test"); const token = first.data.session.token, other = second.data.session.token;
    assert.equal((await call("/api/india-billing/sales")).status, 401); assert.equal((await call("/api/profile", { method: "PUT", token, input: { currency: "INR" } })).status, 200);
    const chart = [{ code: "1000", name: "Cash", type: "asset" }, { code: "1100", name: "Receivables", type: "asset" }, { code: "2101", name: "CGST", type: "liability" }, { code: "2102", name: "SGST", type: "liability" }, { code: "2103", name: "IGST", type: "liability" }, { code: "2104", name: "Cess", type: "liability" }, { code: "4000", name: "Sales", type: "revenue" }]; const ledger = await call("/api/accounting/ledger", { method: "POST", token, input: { accounts: chart } }); const ids = Object.fromEntries(ledger.data.accounts.map((item) => [item.code, item.id]));
    const config = { supplier: { legalName: "Seller Ltd", address: "Mumbai", gstin: "27AAPFU0939F1ZV", stateCode: "27", phone: "", email: "" }, accounts: { settlementAccountId: ids["1000"], receivableAccountId: ids["1100"], revenueAccountId: ids["4000"], cgstAccountId: ids["2101"], sgstAccountId: ids["2102"], igstAccountId: ids["2103"], cessAccountId: ids["2104"] } }; assert.equal((await call("/api/india-billing/settings", { method: "PUT", token, input: config })).status, 200);
    const bill = { mode: "gst_tax_invoice", issueDate: "2026-11-27", placeOfSupplyStateCode: "27", customer: { name: "Buyer", address: "Pune", gstin: "", stateCode: "27" }, settlement: "cash", idempotencyKey: "api-bill-1", notes: "Thank you", lines: [{ description: "Consulting", hsnSac: "9983", quantity: 1, unitMinor: 10000, discountMinor: 0, gstRateBasisPoints: 1800 }] }; const issued = await call("/api/india-billing/sales", { method: "POST", token, input: bill }); assert.equal(issued.status, 201); assert.equal(issued.data.totals.totalMinor, 11800);
    assert.deepEqual((await call("/api/india-billing/sales", { token: other })).data.data, []); assert.equal((await call(`/api/india-billing/sales/${issued.data.id}`, { token: other })).status, 404);
    const printed = await call(`/api/india-billing/sales/${issued.data.id}/print`, { token, text: true }); assert.equal(printed.status, 200); assert.match(printed.data, /Tax Invoice/);
    const exported = await call("/api/workspace/export", { token }); assert.equal(exported.data.data.indiaBilling.sales.length, 1);
  } finally { if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); }); await rm(root, { recursive: true, force: true }); }
});
