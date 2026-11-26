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
  const adapter = (ledger) => ({ listAccounts: (...args) => ledger.listAccounts(...args), trialBalance: (...args) => ledger.trialBalance(...args), post: (...args) => fail ? Promise.reject(new Error("synthetic ledger outage")) : ledger.post(...args) });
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
