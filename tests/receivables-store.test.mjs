import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LedgerStore } from "../core/accounting/ledger-store.mjs";
import { ReceivablesStore } from "../core/accounting/receivables-store.mjs";

const owner = "receivables-owner";
const chart = [{ code: "1100", name: "Accounts receivable", type: "asset" }, { code: "1000", name: "Cash", type: "asset" }, { code: "4000", name: "Sales", type: "revenue" }];
const acceptedQuote = (id = "quote-1", overrides = {}) => ({ id, tenantId: owner, kind: "quotes", status: "accepted", approvedHash: "a".repeat(64), title: "Website project", currency: "INR", totalMinor: 25000, lines: [{ description: "Implementation", quantity: 1, unitPrice: "250.00", unitMinor: 25000, amountMinor: 25000 }], contactSnapshot: { name: "Buyer", company: "Buyer Ltd", email: "buyer@example.test", phone: "" }, sellerSnapshot: { businessName: "Seller Ltd", email: "seller@example.test" }, acceptanceNote: "Customer email confirmation" , ...overrides });

async function fixture({ ledgerAdapter } = {}) {
  const root = await mkdtemp(join(tmpdir(), "businessos-receivables-"));
  const ledger = new LedgerStore({ stateFile: join(root, "ledger.json") }); await ledger.load();
  const initialized = await ledger.initialize(owner, { functionalCurrency: "INR", accounts: chart });
  const ids = Object.fromEntries(initialized.accounts.map((account) => [account.code, account.id]));
  const receivables = new ReceivablesStore({ stateFile: join(root, "receivables.json"), ledger: ledgerAdapter?.(ledger) ?? ledger }); await receivables.load();
  await receivables.configure(owner, { receivableAccountId: ids["1100"], revenueAccountId: ids["4000"], settlementAccountId: ids["1000"] });
  return { root, ledger, receivables, ids, stateFile: join(root, "receivables.json") };
}

const issueInput = (overrides = {}) => ({ issueDate: "2026-11-26", dueDate: "2026-12-26", idempotencyKey: "quote-1:invoice", ...overrides });

test("configures owner ledger mappings with account type validation", async () => {
  const { root, receivables, ids } = await fixture();
  try {
    assert.equal(receivables.settings(owner).receivableAccountId, ids["1100"]);
    assert.equal(receivables.settings("other"), null);
    await assert.rejects(() => receivables.configure(owner, { receivableAccountId: ids["4000"], revenueAccountId: ids["1100"], settlementAccountId: ids["1000"] }), /receivable.*asset/i);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("issues one numbered invoice from one accepted quote and posts receivables", async () => {
  const { root, ledger, receivables, ids } = await fixture();
  try {
    const invoice = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    assert.equal(invoice.number, "INV-2026-000001"); assert.equal(invoice.status, "issued"); assert.equal(invoice.outstandingMinor, 25000);
    assert.equal(invoice.sourceQuoteId, "quote-1"); assert.match(invoice.ledgerJournalId, /^[a-f0-9-]{36}$/);
    const replay = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput({ issueDate: "2026-12-01", idempotencyKey: "different-retry" }));
    assert.equal(replay.id, invoice.id); assert.equal(receivables.listInvoices(owner).data.length, 1);
    const entry = ledger.listEntries(owner).data[0]; assert.equal(entry.sourceReference, `invoice:${invoice.id}`);
    assert.deepEqual(entry.lines.map(({ accountId, side, amountMinor }) => ({ accountId, side, amountMinor })), [{ accountId: ids["1100"], side: "debit", amountMinor: 25000 }, { accountId: ids["4000"], side: "credit", amountMinor: 25000 }]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("allocates unique ordered invoice numbers under concurrent issue requests", async () => {
  const { root, receivables } = await fixture();
  try {
    const invoices = await Promise.all(Array.from({ length: 10 }, (_, index) => receivables.issueFromQuote(owner, acceptedQuote(`quote-${index + 1}`), issueInput({ idempotencyKey: `quote-${index + 1}:invoice` }))));
    assert.deepEqual(invoices.map((invoice) => invoice.number).sort(), Array.from({ length: 10 }, (_, index) => `INV-2026-${String(index + 1).padStart(6, "0")}`));
    assert.equal(new Set(invoices.map((invoice) => invoice.ledgerJournalId)).size, 10);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("persists invoices and exact ledger links across restart", async () => {
  const { root, ledger, receivables, stateFile } = await fixture();
  try {
    const issued = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    const restarted = new ReceivablesStore({ stateFile, ledger }); await restarted.load();
    const invoice = restarted.getInvoice(owner, issued.id);
    assert.equal(invoice.number, issued.number); assert.equal(invoice.ledgerJournalId, issued.ledgerJournalId); assert.equal(invoice.status, "issued");
    assert.equal(restarted.getInvoice("other", issued.id), null);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("keeps a recoverable pending invoice with its original account mapping when ledger posting fails", async () => {
  let fail = true;
  const adapter = (ledger) => ({ listAccounts: (...args) => ledger.listAccounts(...args), trialBalance: (...args) => ledger.trialBalance(...args), assertPostingAllowed: (...args) => ledger.assertPostingAllowed(...args), post: (...args) => fail ? Promise.reject(new Error("synthetic ledger outage")) : ledger.post(...args) });
  const { root, ledger, receivables, ids } = await fixture({ ledgerAdapter: adapter });
  try {
    await assert.rejects(() => receivables.issueFromQuote(owner, acceptedQuote(), issueInput()), /ledger outage/);
    const pending = receivables.listInvoices(owner).data[0]; assert.equal(pending.status, "pending_post"); assert.equal(pending.ledgerJournalId, null);
    await receivables.configure(owner, { receivableAccountId: ids["1000"], revenueAccountId: ids["4000"], settlementAccountId: ids["1100"] });
    fail = false; const result = await receivables.reconcilePending(owner);
    assert.deepEqual(result, { reconciled: 1, failed: 0 });
    assert.equal(receivables.getInvoice(owner, pending.id).status, "issued"); assert.equal(ledger.listEntries(owner).data.length, 1);
    assert.equal(ledger.listEntries(owner).data[0].lines[0].accountId, ids["1100"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects malformed persisted invoices without replacing them", async () => {
  const { root, ledger, receivables, stateFile } = await fixture();
  try {
    await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    const state = JSON.parse(await readFile(stateFile, "utf8")); state.owners[0].invoices[0].totalMinor = 1;
    await writeFile(stateFile, JSON.stringify(state), "utf8");
    const malformed = new ReceivablesStore({ stateFile, ledger });
    await assert.rejects(() => malformed.load(), /Invalid receivables invoice state/);
    assert.equal(JSON.parse(await readFile(stateFile, "utf8")).owners[0].invoices[0].totalMinor, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects draft, foreign-owner, changed-currency and malformed quote snapshots", async () => {
  const { root, receivables } = await fixture();
  try {
    for (const quote of [acceptedQuote("draft", { status: "draft" }), acceptedQuote("foreign", { tenantId: "other" }), acceptedQuote("usd", { currency: "USD" }), acceptedQuote("bad-total", { totalMinor: 0 })]) await assert.rejects(() => receivables.issueFromQuote(owner, quote, issueInput({ idempotencyKey: quote.id })));
    assert.equal(receivables.listInvoices(owner).data.length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects locked dates before creating a receivable record", async () => {
  const { root, ledger, receivables } = await fixture();
  try {
    await ledger.lockPeriod(owner, { from: "2026-11-01", to: "2026-11-30", reason: "Month closed" });
    await assert.rejects(() => receivables.issueFromQuote(owner, acceptedQuote(), issueInput()), /locked accounting period/);
    assert.equal(receivables.listInvoices(owner).data.length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("records partial and full payments exactly once and refuses overpayment", async () => {
  const { root, ledger, receivables, ids } = await fixture();
  try {
    const invoice = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    const firstInput = { accountingDate: "2026-11-30", amountMinor: 10000, method: "bank", externalReference: "BANK-1", idempotencyKey: "payment:1" };
    const first = await receivables.recordPayment(owner, invoice.id, firstInput); const replay = await receivables.recordPayment(owner, invoice.id, structuredClone(firstInput));
    assert.equal(first.id, replay.id); assert.equal(first.status, "posted");
    assert.equal(receivables.getInvoice(owner, invoice.id).status, "partially_paid"); assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 15000);
    const second = await receivables.recordPayment(owner, invoice.id, { accountingDate: "2026-12-01", amountMinor: 15000, method: "cash", externalReference: "CASH-1", idempotencyKey: "payment:2" });
    assert.equal(second.amountMinor, 15000); assert.equal(receivables.getInvoice(owner, invoice.id).status, "paid"); assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 0);
    await assert.rejects(() => receivables.recordPayment(owner, invoice.id, { ...firstInput, idempotencyKey: "overpay", amountMinor: 1 }), /outstanding/);
    const journals = ledger.listEntries(owner).data; assert.equal(journals.length, 3);
    assert.deepEqual(journals[1].lines.map((line) => [line.accountId, line.side]), [[ids["1000"], "debit"], [ids["1100"], "credit"]]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("serializes concurrent payments so their total cannot exceed outstanding", async () => {
  const { root, receivables } = await fixture();
  try {
    const invoice = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    const results = await Promise.allSettled([1, 2].map((number) => receivables.recordPayment(owner, invoice.id, { accountingDate: "2026-12-01", amountMinor: 20000, method: "bank", externalReference: `BANK-${number}`, idempotencyKey: `concurrent:${number}` })));
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1); assert.equal(results.filter((result) => result.status === "rejected").length, 1);
    assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 5000);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("issues ordered credit notes and derives credited invoice status", async () => {
  const { root, ledger, receivables, ids } = await fixture();
  try {
    const invoice = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    const first = await receivables.issueCredit(owner, invoice.id, { accountingDate: "2026-11-28", amountMinor: 5000, reason: "Scope reduced", idempotencyKey: "credit:1" });
    assert.equal(first.number, "CN-2026-000001"); assert.equal(first.status, "posted"); assert.equal(receivables.getInvoice(owner, invoice.id).status, "credited"); assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 20000);
    const second = await receivables.issueCredit(owner, invoice.id, { accountingDate: "2026-11-29", amountMinor: 20000, reason: "Order cancelled", idempotencyKey: "credit:2" });
    assert.equal(second.number, "CN-2026-000002"); assert.equal(receivables.getInvoice(owner, invoice.id).status, "voided_by_full_credit");
    await assert.rejects(() => receivables.issueCredit(owner, invoice.id, { accountingDate: "2026-11-30", amountMinor: 1, reason: "Too much", idempotencyKey: "credit:3" }), /outstanding/);
    const creditJournal = ledger.listEntries(owner).data[1]; assert.deepEqual(creditJournal.lines.map((line) => [line.accountId, line.side]), [[ids["4000"], "debit"], [ids["1100"], "credit"]]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reports aging buckets that reconcile to invoice outstanding", async () => {
  const { root, receivables } = await fixture();
  try {
    const dates = ["2026-12-31", "2026-12-15", "2026-11-15", "2026-10-15", "2026-09-15"];
    for (const [index, dueDate] of dates.entries()) await receivables.issueFromQuote(owner, acceptedQuote(`aging-${index}`), issueInput({ issueDate: "2026-08-01", dueDate, idempotencyKey: `aging:${index}` }));
    const report = receivables.aging(owner, { asOf: "2026-12-31" });
    assert.deepEqual(Object.fromEntries(Object.entries(report.buckets).map(([key, value]) => [key, value.totalMinor])), { current: 25000, days1To30: 25000, days31To60: 25000, days61To90: 25000, days91Plus: 25000 });
    assert.equal(report.totalOutstandingMinor, 125000); assert.equal(report.totalOutstandingMinor, Object.values(report.buckets).reduce((sum, bucket) => sum + bucket.totalMinor, 0));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reconciles a payment after an interrupted ledger post", async () => {
  let fail = false;
  const adapter = (ledger) => ({ listAccounts: (...args) => ledger.listAccounts(...args), trialBalance: (...args) => ledger.trialBalance(...args), assertPostingAllowed: (...args) => ledger.assertPostingAllowed(...args), post: (...args) => fail ? Promise.reject(new Error("synthetic payment outage")) : ledger.post(...args) });
  const { root, ledger, receivables } = await fixture({ ledgerAdapter: adapter });
  try {
    const invoice = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput()); fail = true;
    await assert.rejects(() => receivables.recordPayment(owner, invoice.id, { accountingDate: "2026-11-30", amountMinor: 10000, method: "bank", externalReference: "BANK-PENDING", idempotencyKey: "payment:pending" }), /payment outage/);
    assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 25000); fail = false;
    assert.deepEqual(await receivables.reconcilePending(owner), { reconciled: 1, failed: 0 });
    assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 15000); assert.equal(ledger.listEntries(owner).data.length, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reverses payments and credits with linked immutable journals", async () => {
  const { root, ledger, receivables, stateFile } = await fixture();
  try {
    const invoice = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    const payment = await receivables.recordPayment(owner, invoice.id, { accountingDate: "2026-11-28", amountMinor: 10000, method: "bank", externalReference: "BANK-WRONG", idempotencyKey: "payment:wrong" });
    const credit = await receivables.issueCredit(owner, invoice.id, { accountingDate: "2026-11-29", amountMinor: 5000, reason: "Wrong credit", idempotencyKey: "credit:wrong" });
    const reversedPayment = await receivables.reversePayment(owner, payment.id, { accountingDate: "2026-11-30", reason: "Wrong bank receipt", idempotencyKey: "payment:wrong:reversal" });
    const reversedCredit = await receivables.reverseCredit(owner, credit.id, { accountingDate: "2026-11-30", reason: "Credit entered in error", idempotencyKey: "credit:wrong:reversal" });
    assert.equal(reversedPayment.reversal.status, "posted"); assert.equal(reversedCredit.reversal.status, "posted");
    assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 25000); assert.equal(receivables.getInvoice(owner, invoice.id).status, "issued");
    assert.equal(ledger.listEntries(owner).data.length, 5);
    assert.equal(ledger.listEntries(owner).data[3].reversalOf, payment.ledgerJournalId); assert.equal(ledger.listEntries(owner).data[4].reversalOf, credit.ledgerJournalId);
    assert.equal((await receivables.reversePayment(owner, payment.id, { accountingDate: "2026-11-30", reason: "Wrong bank receipt", idempotencyKey: "payment:wrong:reversal" })).reversal.ledgerJournalId, reversedPayment.reversal.ledgerJournalId);
    const restarted = new ReceivablesStore({ stateFile, ledger }); await restarted.load(); assert.equal(restarted.getInvoice(owner, invoice.id).outstandingMinor, 25000);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reconciles an interrupted settlement reversal", async () => {
  let failReverse = true;
  const adapter = (ledger) => ({ listAccounts: (...args) => ledger.listAccounts(...args), trialBalance: (...args) => ledger.trialBalance(...args), assertPostingAllowed: (...args) => ledger.assertPostingAllowed(...args), assertAccountingDateOpen: (...args) => ledger.assertAccountingDateOpen(...args), post: (...args) => ledger.post(...args), reverse: (...args) => failReverse ? Promise.reject(new Error("synthetic reversal outage")) : ledger.reverse(...args) });
  const { root, receivables } = await fixture({ ledgerAdapter: adapter });
  try {
    const invoice = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput());
    const payment = await receivables.recordPayment(owner, invoice.id, { accountingDate: "2026-11-28", amountMinor: 10000, method: "bank", externalReference: "BANK-1", idempotencyKey: "payment:reconcile" });
    await assert.rejects(() => receivables.reversePayment(owner, payment.id, { accountingDate: "2026-11-30", reason: "Wrong receipt", idempotencyKey: "payment:reconcile:reverse" }), /reversal outage/);
    assert.equal(receivables.invoiceDetail(owner, invoice.id).payments[0].reversal.status, "pending_post"); failReverse = false;
    assert.deepEqual(await receivables.reconcilePending(owner), { reconciled: 1, failed: 0 });
    assert.equal(receivables.getInvoice(owner, invoice.id).outstandingMinor, 25000);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("adds GST to an invoice from a quote: CGST+SGST in state, IGST across states, reversed pro rata by credits", async () => {
  const { root, ledger, receivables, ids } = await fixture();
  try {
    const tax = Object.fromEntries(await Promise.all([["cgst", "2100"], ["sgst", "2110"], ["igst", "2120"]].map(async ([key, code]) => [key, (await ledger.createAccount(owner, { code, name: `${key.toUpperCase()} payable`, type: "liability" })).id])));
    const setup = { supplierStateCode: "27", supplierGstin: "27AAPFU0939F1ZV", cgstAccountId: tax.cgst, sgstAccountId: tax.sgst, igstAccountId: tax.igst };
    await assert.rejects(() => receivables.issueFromQuote(owner, acceptedQuote(), issueInput({ gstRateBasisPoints: 1800 })), /Set up Create Bill/);
    const local = await receivables.issueFromQuote(owner, acceptedQuote(), issueInput({ gstRateBasisPoints: 1800 }), setup);
    assert.deepEqual([local.tax.taxableMinor, local.tax.cgstMinor, local.tax.sgstMinor, local.tax.igstMinor, local.totalMinor, local.outstandingMinor], [25000, 2250, 2250, 0, 29500, 29500]);
    const lines = (entry) => entry.lines.map(({ accountId, side, amountMinor }) => ({ accountId, side, amountMinor }));
    assert.deepEqual(lines(ledger.listEntries(owner).data.find((entry) => entry.id === local.ledgerJournalId)), [
      { accountId: ids["1100"], side: "debit", amountMinor: 29500 }, { accountId: ids["4000"], side: "credit", amountMinor: 25000 },
      { accountId: tax.cgst, side: "credit", amountMinor: 2250 }, { accountId: tax.sgst, side: "credit", amountMinor: 2250 },
    ]);
    const other = await receivables.issueFromQuote(owner, acceptedQuote("quote-2"), issueInput({ idempotencyKey: "quote-2:invoice", gstRateBasisPoints: 1800, placeOfSupplyStateCode: "29" }), setup);
    assert.deepEqual([other.tax.cgstMinor, other.tax.igstMinor, other.totalMinor], [0, 4500, 29500]);
    const credit = await receivables.issueCredit(owner, local.id, { accountingDate: "2026-11-28", amountMinor: 5900, reason: "Scope reduced", idempotencyKey: "gst-credit" });
    assert.deepEqual(lines(ledger.listEntries(owner).data.find((entry) => entry.id === credit.ledgerJournalId)), [
      { accountId: ids["4000"], side: "debit", amountMinor: 5000 }, { accountId: tax.cgst, side: "debit", amountMinor: 450 }, { accountId: tax.sgst, side: "debit", amountMinor: 450 },
      { accountId: ids["1100"], side: "credit", amountMinor: 5900 },
    ]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
