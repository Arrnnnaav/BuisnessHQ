import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LedgerStore } from "../core/accounting/ledger-store.mjs";
import { PayablesStore } from "../core/accounting/payables-store.mjs";

const owner = "payables-owner";
const chart = [
  { code: "1000", name: "Bank", type: "asset" },
  { code: "2000", name: "Accounts payable", type: "liability" },
  { code: "5000", name: "Operating expenses", type: "expense" },
];

async function fixture({ ledgerAdapter } = {}) {
  const root = await mkdtemp(join(tmpdir(), "businessos-payables-"));
  const ledger = new LedgerStore({ stateFile: join(root, "ledger.json") }); await ledger.load();
  const initialized = await ledger.initialize(owner, { functionalCurrency: "INR", accounts: chart });
  const ids = Object.fromEntries(initialized.accounts.map((account) => [account.code, account.id]));
  const payables = new PayablesStore({ stateFile: join(root, "payables.json"), ledger: ledgerAdapter?.(ledger) ?? ledger }); await payables.load();
  await payables.configure(owner, { payableAccountId: ids["2000"], expenseAccountId: ids["5000"], settlementAccountId: ids["1000"] });
  const supplier = await payables.createSupplier(owner, { name: "Paper Supplier", gstin: "27AAPFU0939F1ZV", email: "accounts@supplier.example", phone: "+919876543210", paymentTermsDays: 30 });
  return { root, ledger, payables, ids, supplier, stateFile: join(root, "payables.json") };
}

const billInput = (supplierId, overrides = {}) => ({
  supplierId,
  invoiceReference: "PS-1042",
  issueDate: "2026-11-01",
  dueDate: "2026-12-01",
  notes: "Monthly paper stock",
  lines: [{ description: "Paper", amountMinor: 25000 }],
  idempotencyKey: "bill:PS-1042",
  ...overrides,
});

test("posts a supplier bill to expense and accounts payable exactly once", async () => {
  const { root, ledger, payables, ids, supplier } = await fixture();
  try {
    const bill = await payables.recordBill(owner, billInput(supplier.id));
    assert.equal(bill.number, "BILL-2026-000001"); assert.equal(bill.status, "unpaid"); assert.equal(bill.outstandingMinor, 25000);
    assert.equal(bill.supplierSnapshot.name, "Paper Supplier"); assert.equal(bill.lines[0].description, "Paper");
    assert.equal((await payables.recordBill(owner, billInput(supplier.id))).id, bill.id);
    const entry = ledger.listEntries(owner).data[0];
    assert.deepEqual(entry.lines.map(({ accountId, side, amountMinor }) => ({ accountId, side, amountMinor })), [
      { accountId: ids["5000"], side: "debit", amountMinor: 25000 },
      { accountId: ids["2000"], side: "credit", amountMinor: 25000 },
    ]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("records partial and full payments without overpaying under concurrency", async () => {
  const { root, ledger, payables, ids, supplier } = await fixture();
  try {
    const bill = await payables.recordBill(owner, billInput(supplier.id));
    const first = await payables.recordPayment(owner, bill.id, { accountingDate: "2026-11-15", amountMinor: 10000, method: "bank", externalReference: "BANK-1", idempotencyKey: "payment:1" });
    assert.equal(first.status, "posted"); assert.equal(payables.getBill(owner, bill.id).status, "partially_paid");
    const results = await Promise.allSettled([1, 2].map((index) => payables.recordPayment(owner, bill.id, { accountingDate: "2026-11-16", amountMinor: 15000, method: "cash", externalReference: "", idempotencyKey: `payment:final:${index}` })));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1); assert.equal(payables.getBill(owner, bill.id).status, "paid");
    const paymentEntry = ledger.listEntries(owner).data[1];
    assert.deepEqual(paymentEntry.lines.map(({ accountId, side }) => ({ accountId, side })), [{ accountId: ids["2000"], side: "debit" }, { accountId: ids["1000"], side: "credit" }]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reverses a payment and an unpaid bill with linked immutable journals", async () => {
  const { root, ledger, payables, supplier } = await fixture();
  try {
    const paidBill = await payables.recordBill(owner, billInput(supplier.id));
    const payment = await payables.recordPayment(owner, paidBill.id, { accountingDate: "2026-11-15", amountMinor: 10000, method: "bank", externalReference: "BANK-WRONG", idempotencyKey: "payment:wrong" });
    const reversed = await payables.reversePayment(owner, payment.id, { accountingDate: "2026-11-16", reason: "Wrong bank entry", idempotencyKey: "payment:wrong:reverse" });
    assert.equal(reversed.reversal.status, "posted"); assert.equal(payables.getBill(owner, paidBill.id).outstandingMinor, 25000);
    const unpaidBill = await payables.recordBill(owner, billInput(supplier.id, { invoiceReference: "PS-1043", idempotencyKey: "bill:PS-1043" }));
    const voided = await payables.reverseBill(owner, unpaidBill.id, { accountingDate: "2026-11-17", reason: "Duplicate supplier invoice", idempotencyKey: "bill:PS-1043:reverse" });
    assert.equal(voided.status, "reversed"); assert.equal(ledger.listEntries(owner).data.at(-1).reversalOf, unpaidBill.ledgerJournalId);
    await assert.rejects(() => payables.reverseBill(owner, paidBill.id, { accountingDate: "2026-11-17", reason: "Has payment", idempotencyKey: "bill:paid:reverse" }), /payments/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reports AP aging that reconciles to outstanding bills and isolates owners", async () => {
  const { root, payables, supplier } = await fixture();
  try {
    const dueDates = ["2026-12-31", "2026-12-15", "2026-11-15", "2026-10-15", "2026-09-15"];
    for (const [index, dueDate] of dueDates.entries()) await payables.recordBill(owner, billInput(supplier.id, { invoiceReference: `AGING-${index}`, issueDate: "2026-08-01", dueDate, idempotencyKey: `aging:${index}` }));
    const report = payables.aging(owner, { asOf: "2026-12-31" });
    assert.deepEqual(Object.fromEntries(Object.entries(report.buckets).map(([key, value]) => [key, value.totalMinor])), { current: 25000, days1To30: 25000, days31To60: 25000, days61To90: 25000, days91Plus: 25000 });
    assert.equal(report.totalOutstandingMinor, 125000); assert.equal(payables.listSuppliers("other").length, 0); assert.equal(payables.getBill("other", report.buckets.current.bills[0].id), null);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("posts a paid expense as one bill plus one settlement", async () => {
  const { root, ledger, payables, supplier } = await fixture();
  try {
    const bill = await payables.recordBill(owner, billInput(supplier.id, { invoiceReference: "CASH-1", idempotencyKey: "expense:CASH-1", settlement: { accountingDate: "2026-11-01", method: "cash", externalReference: "", idempotencyKey: "expense:CASH-1:payment" } }));
    assert.equal(bill.status, "paid"); assert.equal(bill.outstandingMinor, 0); assert.equal(ledger.listEntries(owner).data.length, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("recovers a staged bill after an interrupted ledger post and preserves original mappings", async () => {
  let fail = true;
  const adapter = (ledger) => ({ listAccounts: (...args) => ledger.listAccounts(...args), trialBalance: (...args) => ledger.trialBalance(...args), assertPostingAllowed: (...args) => ledger.assertPostingAllowed(...args), post: (...args) => fail ? Promise.reject(new Error("synthetic ledger outage")) : ledger.post(...args), reverse: (...args) => ledger.reverse(...args) });
  const { root, ledger, payables, ids, supplier } = await fixture({ ledgerAdapter: adapter });
  try {
    await assert.rejects(() => payables.recordBill(owner, billInput(supplier.id)), /ledger outage/);
    assert.equal(payables.listBills(owner).data[0].status, "pending_post");
    await payables.configure(owner, { payableAccountId: ids["2000"], expenseAccountId: ids["5000"], settlementAccountId: ids["1000"] });
    fail = false; assert.deepEqual(await payables.reconcilePending(owner), { reconciled: 1, failed: 0 });
    assert.equal(payables.listBills(owner).data[0].status, "unpaid"); assert.equal(ledger.listEntries(owner).data.length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("recovers a staged payment reversal after an interrupted ledger reversal", async () => {
  let failReverse = true;
  const adapter = (ledger) => ({ listAccounts: (...args) => ledger.listAccounts(...args), trialBalance: (...args) => ledger.trialBalance(...args), assertPostingAllowed: (...args) => ledger.assertPostingAllowed(...args), post: (...args) => ledger.post(...args), reverse: (...args) => failReverse ? Promise.reject(new Error("synthetic reversal outage")) : ledger.reverse(...args) });
  const { root, payables, supplier } = await fixture({ ledgerAdapter: adapter });
  try {
    const bill = await payables.recordBill(owner, billInput(supplier.id));
    const payment = await payables.recordPayment(owner, bill.id, { accountingDate: "2026-11-15", amountMinor: 10000, method: "bank", externalReference: "BANK-RETRY", idempotencyKey: "payment:retry" });
    await assert.rejects(() => payables.reversePayment(owner, payment.id, { accountingDate: "2026-11-16", reason: "Wrong payment", idempotencyKey: "payment:retry:reverse" }), /reversal outage/);
    assert.equal(payables.billDetail(owner, bill.id).payments[0].reversal.status, "pending_post");
    failReverse = false; assert.deepEqual(await payables.reconcilePending(owner), { reconciled: 1, failed: 0 });
    assert.equal(payables.getBill(owner, bill.id).outstandingMinor, 25000); assert.equal(payables.billDetail(owner, bill.id).payments[0].reversal.status, "posted");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("posts GST included in a supplier bill to input credit and the rest to the bill's own expense account", async () => {
  const { root, ledger, payables, ids, supplier } = await fixture();
  try {
    const itc = await ledger.createAccount(owner, { code: "1200", name: "GST input credit", type: "asset" });
    const rent = await ledger.createAccount(owner, { code: "6100", name: "Rent", type: "expense" });
    await assert.rejects(() => payables.recordBill(owner, billInput(supplier.id, { taxMinor: 3600 })), /GST input credit account/);
    await payables.configure(owner, { payableAccountId: ids["2000"], expenseAccountId: ids["5000"], settlementAccountId: ids["1000"], inputTaxAccountId: itc.id });
    await assert.rejects(() => payables.recordBill(owner, billInput(supplier.id, { taxMinor: 25000 })), /less than the bill total/);
    await assert.rejects(() => payables.recordBill(owner, billInput(supplier.id, { expenseAccountId: ids["2000"] })), /expense account/);
    const bill = await payables.recordBill(owner, billInput(supplier.id, { lines: [{ description: "Shop rent", amountMinor: 23600 }], taxMinor: 3600, expenseAccountId: rent.id }));
    assert.equal(bill.totalMinor, 23600); assert.equal(bill.outstandingMinor, 23600);
    const entry = ledger.listEntries(owner).data.find((item) => item.id === bill.ledgerJournalId);
    assert.deepEqual(entry.lines.map(({ accountId, side, amountMinor }) => ({ accountId, side, amountMinor })), [
      { accountId: rent.id, side: "debit", amountMinor: 20000 },
      { accountId: itc.id, side: "debit", amountMinor: 3600 },
      { accountId: ids["2000"], side: "credit", amountMinor: 23600 },
    ]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
