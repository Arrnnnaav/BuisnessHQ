import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { BillFiles } from "../core/accounting/bill-files.mjs";
import { buildGstSummary, gstSummaryCsv } from "../core/accounting/gst-summary.mjs";
import { RecurringStore } from "../core/accounting/recurring-store.mjs";

const pdf = (text = "bill") => ({ mimeType: "application/pdf", dataBase64: Buffer.from(`%PDF-1.4\n${text}`).toString("base64") });

test("bill files check type and space, keep one file per bill and accept a retry", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-bill-files-"));
  try {
    const files = new BillFiles({ root, maxTotal: 40 }); const [a, b, c] = ["a", "b", "c"].map((letter) => letter.repeat(8) + "-0000-4000-8000-000000000000");
    assert.equal(await files.info(a), null);
    await assert.rejects(files.save(a, { mimeType: "image/png", dataBase64: pdf().dataBase64 }), /does not match/);
    await assert.rejects(files.save(a, { mimeType: "text/html", dataBase64: "PGI+" }), /photo or PDF/);
    await assert.rejects(files.save("../auth", pdf()), /not found/);
    assert.equal((await files.save(a, pdf())).bytes, 13); assert.equal((await files.save(a, pdf())).bytes, 13);
    await assert.rejects(files.save(a, pdf("other")), /already has/);
    const two = await Promise.allSettled([files.save(b, pdf("x".repeat(6))), files.save(c, pdf("x".repeat(6)))]);
    assert.deepEqual(two.map((item) => item.status), ["fulfilled", "rejected"]); assert.match(two[1].reason.message, /no room/);
    assert.equal((await readdir(root)).length, 2);
    await files.remove(a); await assert.rejects(files.read(a), /no saved file/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("GST summary splits rates and months, follows reversals and protects the CSV", () => {
  const amounts = (taxableMinor, cgstMinor, sgstMinor, igstMinor) => ({ taxableMinor, cgstMinor, sgstMinor, igstMinor, cessMinor: 0, totalMinor: taxableMinor + cgstMinor + sgstMinor + igstMinor });
  const summary = buildGstSummary({
    sales: [
      { status: "issued", number: "B1", issueDate: "2026-11-30", mode: "gst_tax_invoice", customerSnapshot: { name: "=HYPERLINK(1)", gstin: "" }, placeOfSupplyStateCode: "27", lines: [{ hsnSac: "9983", gstRateBasisPoints: 1800, ...amounts(10000, 900, 900, 0) }, { hsnSac: "4820", gstRateBasisPoints: 500, ...amounts(2000, 50, 50, 0) }, { hsnSac: "9984", gstRateBasisPoints: 1800, ...amounts(1000, 90, 90, 0) }] },
      { status: "pending_post", number: "B2", issueDate: "2026-11-30", mode: "gst_tax_invoice", customerSnapshot: { name: "Unposted" }, lines: [] },
    ],
    invoices: [{ id: "i1", number: "INV-1", ledgerJournalId: "j", issueDate: "2026-12-02", totalMinor: 11800, customerSnapshot: { name: "Buyer" }, tax: { ...amounts(10000, 0, 0, 1800), rateBasisPoints: 1800, hsnSac: "9983", placeOfSupplyStateCode: "29" } }],
    credits: [{ status: "posted", number: "CN-1", invoiceId: "i1", accountingDate: "2026-12-03", amountMinor: 500, reason: "Damaged" }],
    bills: [
      { ledgerJournalId: "j", number: "BILL-1", invoiceReference: "S/1", issueDate: "2026-11-10", totalMinor: 5900, taxMinor: 900, supplierSnapshot: { name: "Paper" }, reversal: { status: "posted", accountingDate: "2026-12-05" } },
      { ledgerJournalId: null, number: "BILL-2", invoiceReference: "S/2", issueDate: "2026-11-10", totalMinor: 100, taxMinor: 0, supplierSnapshot: { name: "Unposted" } },
    ],
  }, { from: "2026-11-01", to: "2026-12-31" });
  assert.deepEqual(summary.months.map((row) => [row.month, row.salesTaxableMinor, row.outputTaxMinor, row.creditNotesMinor, row.inputCreditMinor, row.differenceMinor]), [["2026-11", 13000, 2080, 0, 900, 1180], ["2026-12", 10000, 1800, 500, -900, 2700]]);
  assert.equal(summary.total.inputCreditMinor, 0); assert.deepEqual(summary.sales.map((row) => [row.number, row.rateBasisPoints, row.hsnSac]), [["B1", 1800, "9983 9984"], ["B1", 500, "4820"], ["INV-1", 1800, "9983"]]);
  const csv = gstSummaryCsv(summary); assert.match(csv, /'=HYPERLINK\(1\)/); assert.match(csv, /2026-12,100\.00,0\.00,0\.00,18\.00,0\.00,18\.00,5\.00,-50\.00,-9\.00,27\.00/);
  assert.throws(() => buildGstSummary({}, { from: "2026-12-01", to: "2026-11-01" }), /valid report period/);
});

test("repeats clamp to short months, wait after missed months and never go back before setup", async () => {
  const store = new RecurringStore({ stateFile: "unused", writeState: async () => {} });
  const source = { id: "rent", status: "unpaid", ledgerJournalId: "j", issueDate: "2026-12-31", dueDate: "2027-01-05", supplierId: "s", supplierSnapshot: { name: "Landlord" }, lines: [{ description: "Rent" }], totalMinor: 100, taxMinor: 0, posting: { expenseAccountId: "e" }, notes: "" };
  const item = await store.repeat("one", { kind: "bill", source, today: "2026-12-31" });
  await assert.rejects(store.repeat("one", { kind: "bill", source, today: "2026-12-31" }), /already repeats/);
  const due = (today, recorded = []) => store.due("one", { today, recorded: new Set(recorded) }).map((row) => row.issueDate);
  assert.deepEqual(due("2027-01-30"), []); assert.deepEqual(due("2027-03-01"), ["2027-01-31", "2027-02-28"]);
  assert.deepEqual(due("2027-03-01", [`recurring:${item.id}:2027-01`]), ["2027-02-28"]);
  assert.equal(store.due("one", { today: "2027-02-28", recorded: new Set() })[1].dueDate, "2027-03-05");
  await assert.rejects(store.skip("two", item.id, "2027-01"), /not found/); await store.skip("one", item.id, "2027-01"); assert.deepEqual(due("2027-03-01"), ["2027-02-28"]);
  assert.deepEqual(store.due("two", { today: "2030-01-01", recorded: new Set() }), []);
  const old = await store.repeat("one", { kind: "bill", source: { ...source, id: "old", issueDate: "2025-01-10", dueDate: "2025-01-10" }, today: "2026-12-20" }); assert.equal(old.fromMonth, "2026-12");
  await store.stop("one", item.id); await store.stop("one", old.id); assert.deepEqual(due("2030-01-01"), []);
});

test("API keeps bill files private, prepares a repeat, closes its task once recorded and exports GST", async () => {
  const root = await mkdtemp(join(tmpdir(), "bos-0-1-4-"));
  const child = spawn(process.execPath, ["apps/server.mjs"], { env: { ...process.env, BUSINESSOS_DATA_ROOT: root, BUSINESSOS_STORAGE: "json", HOST: "127.0.0.1", PORT: "0" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  try {
    const origin = await new Promise((resolve, reject) => { let output = ""; const timer = setTimeout(() => reject(new Error("Server startup timeout")), 15000); child.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/BusinessOS dashboard: (http:\/\/127\.0\.0\.1:\d+)/); if (match) { clearTimeout(timer); resolve(match[1]); } }); child.once("exit", () => reject(new Error("Server exited"))); });
    const raw = (path, { method = "GET", input, token } = {}) => fetch(`${origin}${path}`, { method, headers: { ...(input ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}) });
    const call = async (path, options) => { const response = await raw(path, options); return { status: response.status, data: await response.json() }; };
    const register = async (email) => (await call("/api/auth/register", { method: "POST", input: { name: email, email, password: "Synthetic-bill-files-2026" } })).data.session.token;
    const token = await register("files-one@example.test"); const other = await register("files-two@example.test");
    await call("/api/profile", { method: "PUT", token, input: { currency: "INR" } });
    const ledger = await call("/api/accounting/ledger", { method: "POST", token, input: { accounts: [{ code: "1000", name: "Bank", type: "asset" }, { code: "1200", name: "GST input credit", type: "asset" }, { code: "2000", name: "Payable", type: "liability" }, { code: "5000", name: "Rent", type: "expense" }] } });
    const ids = Object.fromEntries(ledger.data.accounts.map((account) => [account.code, account.id]));
    await call("/api/payables/settings", { method: "PUT", token, input: { payableAccountId: ids["2000"], expenseAccountId: ids["5000"], settlementAccountId: ids["1000"], inputTaxAccountId: ids["1200"] } });
    const supplier = await call("/api/payables/suppliers", { method: "POST", token, input: { name: "Landlord", paymentTermsDays: 0 } });
    // Dated in an earlier month on the 1st, so this month's repeat is waiting whatever day the test runs.
    const now = new Date(); const past = new Date(now.getFullYear(), now.getMonth() - 1, 1); const pad = (value) => String(value).padStart(2, "0"); const issueDate = `${past.getFullYear()}-${pad(past.getMonth() + 1)}-01`;
    const input = { supplierId: supplier.data.id, invoiceReference: "RENT-1", issueDate, dueDate: issueDate, lines: [{ description: "Rent", amountMinor: 11800 }], taxMinor: 1800, idempotencyKey: "rent-1" };
    const bill = await call("/api/payables/bills", { method: "POST", token, input }); assert.equal(bill.status, 201);

    const path = `/api/payables/bills/${bill.data.id}`;
    assert.equal((await call(`${path}/file`, { token })).status, 404);
    assert.equal((await call(`${path}/file`, { method: "POST", token, input: pdf() })).status, 201);
    for (const method of ["GET", "DELETE"]) assert.equal((await call(`${path}/file`, { method, token: other })).status, 404);
    assert.equal((await call(`${path}/file`, { method: "POST", token: other, input: pdf() })).status, 404);
    const saved = await raw(`${path}/file`, { token }); assert.equal(await saved.text(), "%PDF-1.4\nbill"); assert.match(saved.headers.get("content-disposition"), /^attachment; filename="BILL-/);
    assert.deepEqual((await call(path, { token })).data.file, { mimeType: "application/pdf", bytes: 13 });

    assert.equal((await call("/api/recurring", { method: "POST", token: other, input: { kind: "bill", sourceId: bill.data.id } })).status, 404);
    assert.equal((await call("/api/recurring", { method: "POST", token, input: { kind: "bill", sourceId: bill.data.id } })).status, 201);
    const { due } = (await call("/api/recurring", { token })).data; assert.equal(due.length, 1); assert.equal(due[0].draft.amountMinor, 11800);
    assert.equal((await call("/api/payables/bills", { token })).data.data.length, 1, "a repeat never records a bill by itself");
    const repeatTask = async () => (await call("/api/tasks", { token })).data.find((task) => task.source === "recurring"); assert.equal((await repeatTask()).status, "open");
    assert.equal((await call("/api/payables/bills", { method: "POST", token, input: { ...input, invoiceReference: "RENT-2", issueDate: due[0].issueDate, dueDate: due[0].dueDate, idempotencyKey: due[0].key } })).status, 201);
    assert.equal((await call("/api/recurring", { token })).data.due.length, 0); assert.equal((await repeatTask()).status, "done");

    const range = `from=${issueDate}&to=${due[0].issueDate}`; const summary = await call(`/api/accounting/reports/gst?${range}`, { token });
    assert.equal(summary.data.total.inputCreditMinor, 3600); assert.equal((await call(`/api/accounting/reports/gst?${range}`, { token: other })).status, 409);
    assert.match(await (await raw(`/api/accounting/reports/gst/export?${range}`, { token })).text(), /RENT-2,Landlord/);
  } finally { if (child.exitCode === null) await new Promise((resolve) => { child.once("exit", resolve); child.send({ type: "businessos.shutdown" }); }); await rm(root, { recursive: true, force: true }); }
});
