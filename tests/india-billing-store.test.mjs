import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LedgerStore } from "../core/accounting/ledger-store.mjs";
import { IndiaBillingStore } from "../core/accounting/india-billing-store.mjs";

const owner = "india-billing-owner";
const chart = [{ code: "1000", name: "Cash", type: "asset" }, { code: "1100", name: "Receivables", type: "asset" }, { code: "2101", name: "CGST payable", type: "liability" }, { code: "2102", name: "SGST payable", type: "liability" }, { code: "2103", name: "IGST payable", type: "liability" }, { code: "2104", name: "Cess payable", type: "liability" }, { code: "4000", name: "Sales", type: "revenue" }];

async function fixture({ ledgerAdapter } = {}) {
  const root = await mkdtemp(join(tmpdir(), "bos-india-billing-")); const ledger = new LedgerStore({ stateFile: join(root, "ledger.json") }); await ledger.load();
  const initialized = await ledger.initialize(owner, { functionalCurrency: "INR", accounts: chart }); const ids = Object.fromEntries(initialized.accounts.map((account) => [account.code, account.id]));
  const store = new IndiaBillingStore({ stateFile: join(root, "india-billing.json"), ledger: ledgerAdapter?.(ledger) ?? ledger }); await store.load();
  await store.configure(owner, { supplier: { legalName: "Seller Pvt Ltd", address: "Mumbai", gstin: "27AAPFU0939F1ZV", stateCode: "27", phone: "", email: "" }, accounts: { settlementAccountId: ids["1000"], receivableAccountId: ids["1100"], revenueAccountId: ids["4000"], cgstAccountId: ids["2101"], sgstAccountId: ids["2102"], igstAccountId: ids["2103"], cessAccountId: ids["2104"] } });
  return { root, ledger, store, ids, stateFile: join(root, "india-billing.json") };
}

test("saves reusable bill templates and returns detached owner-scoped copies", async () => {
  const { root, store } = await fixture(); try {
    const template = await store.saveTemplate(owner, { name: "Consulting bill", mode: "gst_tax_invoice", notes: "Payment due in 7 days", lines: [{ description: "Consulting", hsnSac: "9983", quantity: 1, unitMinor: 10000, discountMinor: 0, gstRateBasisPoints: 1800 }] });
    assert.equal(store.listTemplates(owner).length, 1); assert.deepEqual(store.listTemplates("other"), []); template.name = "changed"; assert.equal(store.listTemplates(owner)[0].name, "Consulting bill");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("updates and deletes bill templates without crossing owners", async () => {
  const { root, store } = await fixture(); try {
    const template = await store.saveTemplate(owner, { name: "Old", mode: "non_gst_invoice", notes: "", lines: [{ description: "Service", hsnSac: "", quantity: 1, unitMinor: 1000, discountMinor: 0, gstRateBasisPoints: 0 }] });
    const updated = await store.updateTemplate(owner, template.id, { name: "New", mode: "non_gst_invoice", notes: "Updated", lines: [{ description: "Service", hsnSac: "", quantity: 2, unitMinor: 1000, discountMinor: 0, gstRateBasisPoints: 0 }] }); assert.equal(updated.name, "New");
    await assert.rejects(() => store.deleteTemplate("other", template.id), /not found/); assert.equal((await store.deleteTemplate(owner, template.id)).deleted, true); assert.deepEqual(store.listTemplates(owner), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("requires GSTIN state prefixes to match declared supplier and customer states", async () => {
  const { root, store } = await fixture(); try {
    const settings = store.settings(owner); settings.supplier.stateCode = "29"; await assert.rejects(() => store.configure(owner, settings), /GSTIN state/);
    await assert.rejects(() => store.issue(owner, { mode: "gst_tax_invoice", issueDate: "2026-11-27", placeOfSupplyStateCode: "27", customer: { name: "Buyer", address: "", gstin: "29AAPFU0939F1ZV", stateCode: "27" }, settlement: "cash", idempotencyKey: "mismatch", notes: "", lines: [{ description: "Service", hsnSac: "9983", quantity: 1, unitMinor: 5000, discountMinor: 0, gstRateBasisPoints: 1800 }] }), /GSTIN state/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reconciles a bill after an interrupted ledger post", async () => {
  let unavailable = true; const adapter = (ledger) => ({ listAccounts: (...args) => ledger.listAccounts(...args), post: (...args) => unavailable ? Promise.reject(new Error("synthetic ledger outage")) : ledger.post(...args) });
  const { root, store, ledger } = await fixture({ ledgerAdapter: adapter }); try {
    const input = { mode: "non_gst_invoice", issueDate: "2026-11-27", placeOfSupplyStateCode: "", customer: { name: "Buyer", address: "", gstin: "", stateCode: "" }, settlement: "cash", idempotencyKey: "pending-sale", notes: "", lines: [{ description: "Service", hsnSac: "", quantity: 1, unitMinor: 5000, discountMinor: 0, gstRateBasisPoints: 0 }] };
    await assert.rejects(() => store.issue(owner, input), /ledger outage/); assert.equal(store.listSales(owner).data[0].status, "pending_post"); unavailable = false;
    assert.deepEqual(await store.reconcilePending(owner), { reconciled: 1, failed: 0 }); assert.equal(store.listSales(owner).data[0].status, "issued"); assert.equal(ledger.listEntries(owner).data.length, 1);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("issues a GST bill once, saves the sale and posts a balanced cash journal", async () => {
  const { root, ledger, store, ids, stateFile } = await fixture(); try {
    const input = { mode: "gst_tax_invoice", issueDate: "2026-04-02", placeOfSupplyStateCode: "27", customer: { name: "Buyer Ltd", address: "Pune", gstin: "27AAPFU0939F1ZV", stateCode: "27" }, settlement: "cash", idempotencyKey: "counter-sale-1", notes: "Thank you", lines: [{ description: "Consulting", hsnSac: "9983", quantity: 2, unitMinor: 10000, discountMinor: 1000, gstRateBasisPoints: 1800 }] };
    const bill = await store.issue(owner, input); const replay = await store.issue(owner, structuredClone(input));
    assert.equal(bill.number, "B26-27/000001"); assert.equal(replay.id, bill.id); assert.equal(bill.totals.totalMinor, 22420); assert.equal(store.listSales(owner).data.length, 1);
    const entry = ledger.listEntries(owner).data[0]; assert.deepEqual(entry.lines.map((line) => [line.accountId, line.side, line.amountMinor]), [[ids["1000"], "debit", 22420], [ids["4000"], "credit", 19000], [ids["2101"], "credit", 1710], [ids["2102"], "credit", 1710]]);
    const restarted = new IndiaBillingStore({ stateFile, ledger }); await restarted.load(); assert.equal(restarted.listSales(owner).data[0].ledgerJournalId, bill.ledgerJournalId);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("uses Indian financial-year counters and posts credit sales to receivables", async () => {
  const { root, ledger, store, ids } = await fixture(); try {
    const base = { mode: "non_gst_invoice", placeOfSupplyStateCode: "", customer: { name: "Buyer", address: "", gstin: "", stateCode: "" }, settlement: "credit", notes: "", lines: [{ description: "Service", hsnSac: "", quantity: 1, unitMinor: 5000, discountMinor: 0, gstRateBasisPoints: 0 }] };
    const march = await store.issue(owner, { ...base, issueDate: "2027-03-31", idempotencyKey: "march" }); const april = await store.issue(owner, { ...base, issueDate: "2027-04-01", idempotencyKey: "april" });
    assert.equal(march.number, "B26-27/000001"); assert.equal(april.number, "B27-28/000001"); assert.equal(ledger.listEntries(owner).data[0].lines[0].accountId, ids["1100"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("credit sales carry a due date, take part payments to the receivable and age until paid", async () => {
  const { root, store, ledger, ids } = await fixture(); try {
    const input = { mode: "non_gst_invoice", issueDate: "2026-11-01", dueDate: "2026-11-30", placeOfSupplyStateCode: "", customer: { name: "Annapoorna Stores", address: "", gstin: "", stateCode: "" }, settlement: "credit", idempotencyKey: "credit-sale", notes: "", lines: [{ description: "Racks", hsnSac: "", quantity: 1, unitMinor: 10000, discountMinor: 0, gstRateBasisPoints: 0 }] };
    await assert.rejects(() => store.issue(owner, { ...input, settlement: "cash", idempotencyKey: "cash-with-due" }), /Due date/);
    const sale = await store.issue(owner, input); assert.equal(sale.dueDate, "2026-11-30");
    assert.equal(store.getSale(owner, sale.id).outstandingMinor, 10000);
    assert.equal(store.creditAging(owner, "2026-12-10").buckets.days1To30.totalMinor, 10000);
    await assert.rejects(() => store.recordReceipt(owner, sale.id, { accountingDate: "2026-10-31", amountMinor: 100, method: "cash", idempotencyKey: "early" }), /on or after/);
    await assert.rejects(() => store.recordReceipt(owner, sale.id, { accountingDate: "2026-11-05", amountMinor: 10001, method: "cash", idempotencyKey: "too-much" }), /more than/);
    const paid = await store.recordReceipt(owner, sale.id, { accountingDate: "2026-11-05", amountMinor: 4000, method: "bank", externalReference: "UTR123", idempotencyKey: "part" });
    assert.equal(paid.outstandingMinor, 6000);
    assert.equal((await store.recordReceipt(owner, sale.id, { accountingDate: "2026-11-05", amountMinor: 4000, method: "bank", externalReference: "UTR123", idempotencyKey: "part" })).outstandingMinor, 6000, "retry is not double-counted");
    const entry = ledger.listEntries(owner).data.at(-1);
    assert.deepEqual(entry.lines.map(({ accountId, side, amountMinor }) => ({ accountId, side, amountMinor })), [{ accountId: ids["1000"], side: "debit", amountMinor: 4000 }, { accountId: ids["1100"], side: "credit", amountMinor: 4000 }]);
    assert.equal(store.creditAging(owner, "2026-11-04").totalOutstandingMinor, 10000, "payments after the aging date are not counted");
    assert.equal(store.creditAging(owner, "2026-12-10").totalOutstandingMinor, 6000);
    await store.recordReceipt(owner, sale.id, { accountingDate: "2026-11-20", amountMinor: 6000, method: "cash", idempotencyKey: "rest" });
    assert.equal(store.creditAging(owner, "2026-12-10").totalOutstandingMinor, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});
