import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LedgerStore } from "../core/accounting/ledger-store.mjs";
import { BankReconciliationStore, parseStatementAmount, parseStatementCsv, parseStatementDate } from "../core/accounting/bank-reconciliation-store.mjs";

const owner = "bank-owner";
const chart = [
  { code: "1000", name: "Bank", type: "asset" },
  { code: "1100", name: "Cash", type: "asset" },
  { code: "2000", name: "Accounts payable", type: "liability" },
  { code: "4000", name: "Sales", type: "revenue" },
  { code: "4100", name: "Interest income", type: "revenue" },
  { code: "5100", name: "Bank charges", type: "expense" },
];

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "businessos-bankrec-"));
  const ledger = new LedgerStore({ stateFile: join(root, "ledger.json") }); await ledger.load();
  const initialized = await ledger.initialize(owner, { functionalCurrency: "INR", accounts: chart });
  const ids = Object.fromEntries(initialized.accounts.map((account) => [account.code, account.id]));
  const post = (key, date, debit, credit, amountMinor) => ledger.post(owner, { accountingDate: date, description: key, sourceReference: key, idempotencyKey: key, lines: [{ accountId: debit, side: "debit", amountMinor }, { accountId: credit, side: "credit", amountMinor }] });
  // Books: a customer paid 5,000.00 into the bank; we paid a supplier 1,200.00.
  const receipt = await post("sale-receipt", "2026-11-03", ids["1000"], ids["4000"], 500000);
  const payment = await post("supplier-payment", "2026-11-10", ids["2000"], ids["1000"], 120000);
  const stateFile = join(root, "bank.json");
  const bank = new BankReconciliationStore({ stateFile, ledger }); await bank.load();
  return { root, ledger, bank, ids, receipt, payment, post, stateFile };
}

// Indian-bank style: preamble rows, DD/MM/YYYY, separate withdrawal/deposit columns.
const CSV = `Account Statement,,,,
Account No,XXXX1234,,,
Date,Narration,Chq/Ref No,Withdrawal Amt,Deposit Amt
04/11/2026,"NEFT CR-ACME, TRADERS",UTR001,,"5,000.00"
11/11/2026,IMPS supplier,UTR002,1200.00,
30/11/2026,SMS CHARGES,,17.70,
30/11/2026,Interest credit,,,4.25
Total,,,,`;
const OPENING = 1000000; // 10,000.00
const CLOSING = OPENING + 500000 - 120000 - 1770 + 425;

test("parses real-world statement formats into signed minor units", () => {
  assert.equal(parseStatementDate("04/11/2026"), "2026-11-04");
  assert.equal(parseStatementDate("04/11/2026", "MDY"), "2026-04-11");
  assert.equal(parseStatementDate("2026-11-04"), "2026-11-04");
  assert.equal(parseStatementDate("04-Nov-26"), "2026-11-04");
  assert.equal(parseStatementDate("31/02/2026"), null);
  assert.equal(parseStatementAmount("₹ 1,234.50", 2), 123450);
  assert.equal(parseStatementAmount("(12.00)", 2), -1200);
  assert.equal(parseStatementAmount("12.00 Dr", 2), -1200);
  assert.equal(parseStatementAmount("", 2), null);
  assert.throws(() => parseStatementAmount("1.234", 2), /not a valid amount/);
  const lines = parseStatementCsv(CSV);
  assert.deepEqual(lines.map((line) => [line.date, line.amountMinor, line.reference]), [["2026-11-04", 500000, "UTR001"], ["2026-11-11", -120000, "UTR002"], ["2026-11-30", -1770, ""], ["2026-11-30", 425, ""]]);
  assert.equal(lines[0].description, "NEFT CR-ACME, TRADERS");
  assert.deepEqual(parseStatementCsv("Date,Description,Amount\n2026-11-01,Fee,-5.00", { dateFormat: "YMD" }).map((line) => line.amountMinor), [-500]);
  assert.throws(() => parseStatementCsv("foo,bar\n1,2"), /header row/);
  assert.throws(() => parseStatementCsv("Date,Narration\n01/11/2026,x"), /amount column/);
  assert.throws(() => parseStatementCsv("Date,Narration,Withdrawal,Deposit\n01/11/2026,x,5,6"), /both a withdrawal and a deposit/);
});

test("refuses unbalanced, duplicate and non-bank imports", async () => {
  const { root, bank, ids } = await fixture();
  try {
    await assert.rejects(bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING + 1 }), /add up to/);
    await assert.rejects(bank.importStatement(owner, { bankAccountId: ids["4000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING }), /asset account/);
    await assert.rejects(bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: 1.5, closingBalanceMinor: CLOSING }), /whole number/);
    await bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING });
    await assert.rejects(bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING }), /already imported/);
    assert.deepEqual(bank.listStatements("someone-else"), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("suggests, matches, records bank-only items and completes with a verifiable receipt", async () => {
  const { root, ledger, bank, ids, receipt, payment, stateFile } = await fixture();
  try {
    const statement = await bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING });
    assert.equal(statement.from, "2026-11-04"); assert.equal(statement.to, "2026-11-30");
    const [deposit, withdrawal, fee, interest] = statement.lines;

    // Suggestions pair equal signed amounts within a week; fees have no journal yet.
    const suggested = bank.suggestions(owner, statement.id);
    assert.deepEqual(suggested.map((item) => [item.lineId, item.entryId]), [[deposit.id, receipt.id], [withdrawal.id, payment.id]]);
    // Suggestions are not matches.
    assert.equal(bank.statement(owner, statement.id).lines.every((line) => !line.match), true);

    await assert.rejects(bank.match(owner, statement.id, withdrawal.id, receipt.id), /does not equal/);
    await bank.match(owner, statement.id, deposit.id, receipt.id);
    await assert.rejects(bank.match(owner, statement.id, withdrawal.id, receipt.id), /does not equal|already matched/);
    await bank.match(owner, statement.id, withdrawal.id, payment.id);
    assert.deepEqual(bank.candidates(owner, statement.id, withdrawal.id), [], "a used journal is never offered again");

    await assert.rejects(bank.complete(owner, statement.id), /2 statement lines are not matched/);
    await assert.rejects(bank.recordAdjustment(owner, statement.id, fee.id, { counterAccountId: ids["1000"] }), /other than the bank/);
    const charged = await bank.recordAdjustment(owner, statement.id, fee.id, { counterAccountId: ids["5100"], description: "SMS charges" });
    assert.deepEqual(charged.entry.lines.map((line) => [line.accountId, line.side, line.amountMinor]), [[ids["1000"], "credit", 1770], [ids["5100"], "debit", 1770]]);
    await bank.recordAdjustment(owner, statement.id, interest.id, { counterAccountId: ids["4100"] });
    await assert.rejects(bank.recordAdjustment(owner, statement.id, interest.id, { counterAccountId: ids["4100"] }), /already matched/);
    await assert.rejects(bank.unmatch(owner, statement.id, fee.id), /Reverse that journal/);
    assert.equal(ledger.listEntries(owner, { accountId: ids["5100"] }).data.length, 1);

    const done = await bank.complete(owner, statement.id);
    assert.equal(done.status, "reconciled");
    // Books (no opening balance journal) = 5000 - 1200 - 17.70 + 4.25; bank closing includes the 10,000 opening.
    assert.equal(done.receipt.ledgerBalanceMinor, 500000 - 120000 - 1770 + 425);
    assert.equal(done.receipt.outstandingMinor, 0);
    assert.equal(done.receipt.differenceMinor, -OPENING, "a missing opening balance shows up as the difference");
    await assert.rejects(bank.unmatch(owner, statement.id, deposit.id), /already reconciled/);

    // Restart: state and receipt survive and verify; tampering is detected.
    const reloaded = new BankReconciliationStore({ stateFile, ledger }); await reloaded.load();
    assert.equal(reloaded.statement(owner, statement.id).receipt.receiptDigest, done.receipt.receiptDigest);
    const raw = JSON.parse(await readFile(stateFile, "utf8")); raw.owners[0].statements[0].receipt.closingBalanceMinor += 1;
    await writeFile(stateFile, JSON.stringify(raw));
    await assert.rejects(new BankReconciliationStore({ stateFile, ledger }).load(), /receipt/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("reversed journals never match and an interrupted adjustment posts once", async () => {
  const { root, ledger, bank, ids, receipt, stateFile } = await fixture();
  try {
    await ledger.reverse(owner, receipt.id, { accountingDate: "2026-11-05", reason: "Bounced", idempotencyKey: "rev-sale" });
    const statement = await bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING });
    const [deposit, , fee] = statement.lines;
    assert.equal(bank.suggestions(owner, statement.id).some((item) => item.lineId === deposit.id), false);
    await assert.rejects(bank.match(owner, statement.id, deposit.id, receipt.id), /reversed/);

    // Crash between the ledger post and the final save: a retry reuses the key.
    let failSave = false;
    const flaky = new BankReconciliationStore({ stateFile, ledger, writeState: async (file, state) => { if (failSave) throw new Error("disk full"); const { writeJsonAtomically } = await import("../core/storage/atomic-json.mjs"); return writeJsonAtomically(file, state); } });
    await flaky.load();
    const originalPost = ledger.post.bind(ledger);
    ledger.post = async (...args) => { const entry = await originalPost(...args); failSave = true; return entry; };
    await assert.rejects(flaky.recordAdjustment(owner, statement.id, fee.id, { counterAccountId: ids["5100"] }), /disk full/);
    ledger.post = originalPost; failSave = false;
    const retry = new BankReconciliationStore({ stateFile, ledger }); await retry.load();
    assert.equal(retry.statement(owner, statement.id).lines[2].match.status, "pending_post");
    await retry.recordAdjustment(owner, statement.id, fee.id, { counterAccountId: ids["5100"] });
    assert.equal(ledger.listEntries(owner, { accountId: ids["5100"] }).data.length, 1, "retry never posts a second journal");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("books that agree with the bank reconcile to zero, and uncleared cheques carry forward", async () => {
  const { root, bank, ids, post } = await fixture();
  try {
    // Opening balance entered before the statement starts is covered by the bank's opening balance.
    await post("opening", "2026-10-31", ids["1000"], ids["2000"], OPENING);
    // A cheque written on 28 Nov that the bank has not cleared yet.
    const cheque = await post("cheque-77", "2026-11-28", ids["2000"], ids["1000"], 30000);
    const first = await bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING });
    for (const item of bank.suggestions(owner, first.id)) await bank.match(owner, first.id, item.lineId, item.entryId);
    await bank.recordAdjustment(owner, first.id, first.lines[2].id, { counterAccountId: ids["5100"] });
    await bank.recordAdjustment(owner, first.id, first.lines[3].id, { counterAccountId: ids["4100"] });
    const done = await bank.complete(owner, first.id);
    assert.deepEqual(done.receipt.outstandingEntryIds, [cheque.id]);
    assert.equal(done.receipt.outstandingMinor, -30000);
    assert.equal(done.receipt.differenceMinor, 0, "books minus the uncleared cheque equal the bank");

    // December: the cheque clears. It is dated before the statement but was carried as outstanding.
    const december = await bank.importStatement(owner, { bankAccountId: ids["1000"], csv: "Date,Narration,Amount\n02/12/2026,CHQ 77,-300.00", openingBalanceMinor: CLOSING, closingBalanceMinor: CLOSING - 30000 });
    assert.deepEqual(bank.suggestions(owner, december.id).map((item) => item.entryId), [cheque.id], "the carried cheque is suggested");
    assert.deepEqual(bank.candidates(owner, december.id, december.lines[0].id).map((entry) => entry.id), [cheque.id]);
    await bank.match(owner, december.id, december.lines[0].id, cheque.id);
    const cleared = await bank.complete(owner, december.id);
    assert.deepEqual(cleared.receipt.outstandingEntryIds, []);
    assert.equal(cleared.receipt.differenceMinor, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a byte-order mark from Excel exports does not hide the header", () => {
  assert.equal(parseStatementCsv("﻿Date,Narration,Amount\n01/11/2026,Fee,-5.00")[0].amountMinor, -500);
});

test("a refused adjustment frees the line, and a reversed match no longer clears it", async () => {
  const { root, ledger, bank, ids, receipt } = await fixture();
  try {
    const statement = await bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING });
    const [deposit, , fee] = statement.lines;

    // Locked month: the ledger refuses, and the line is not left stuck as pending.
    await ledger.lockPeriod(owner, { from: "2026-11-01", to: "2026-11-30", reason: "Closed" });
    await assert.rejects(bank.recordAdjustment(owner, statement.id, fee.id, { counterAccountId: ids["5100"] }), /locked/i);
    assert.equal(bank.statement(owner, statement.id).lines[2].match, null);

    // A match whose journal is later reversed stops counting and can be matched again.
    await bank.match(owner, statement.id, deposit.id, receipt.id);
    await ledger.reverse(owner, receipt.id, { accountingDate: "2026-12-01", reason: "Wrong customer", idempotencyKey: "rev-receipt" });
    assert.equal(bank.statement(owner, statement.id).lines[0].match.reversed, true);
    assert.equal(bank.listStatements(owner)[0].matchedCount, 0);
    await assert.rejects(bank.complete(owner, statement.id), /4 statement lines are not matched/);
    await bank.unmatch(owner, statement.id, deposit.id);
    assert.equal(bank.statement(owner, statement.id).lines[0].match, null);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("a reversed adjustment can be recorded again, and a reversal after the statement end keeps the receipt balanced", async () => {
  const { root, ledger, bank, ids, receipt, payment } = await fixture();
  try {
    await ledger.post(owner, { accountingDate: "2026-10-31", description: "opening", sourceReference: "opening", idempotencyKey: "opening", lines: [{ accountId: ids["1000"], side: "debit", amountMinor: OPENING }, { accountId: ids["2000"], side: "credit", amountMinor: OPENING }] });
    // A cheque written 28 Nov, still uncleared on 30 Nov, cancelled on 5 Dec.
    const cheque = await ledger.post(owner, { accountingDate: "2026-11-28", description: "cheque", sourceReference: "cheque", idempotencyKey: "cheque", lines: [{ accountId: ids["2000"], side: "debit", amountMinor: 30000 }, { accountId: ids["1000"], side: "credit", amountMinor: 30000 }] });
    await ledger.reverse(owner, cheque.id, { accountingDate: "2026-12-05", reason: "Cancelled", idempotencyKey: "rev-cheque" });
    const statement = await bank.importStatement(owner, { bankAccountId: ids["1000"], csv: CSV, openingBalanceMinor: OPENING, closingBalanceMinor: CLOSING });
    const [deposit, withdrawal, fee, interest] = statement.lines;
    await bank.match(owner, statement.id, deposit.id, receipt.id);
    await bank.match(owner, statement.id, withdrawal.id, payment.id);
    const wrong = await bank.recordAdjustment(owner, statement.id, fee.id, { counterAccountId: ids["4100"] });
    await ledger.reverse(owner, wrong.entry.id, { accountingDate: "2026-11-30", reason: "Wrong account", idempotencyKey: "rev-fee" });
    const fixed = await bank.recordAdjustment(owner, statement.id, fee.id, { counterAccountId: ids["5100"] });
    assert.notEqual(fixed.entry.id, wrong.entry.id);
    await bank.recordAdjustment(owner, statement.id, interest.id, { counterAccountId: ids["4100"] });
    const done = await bank.complete(owner, statement.id);
    assert.deepEqual(done.receipt.outstandingEntryIds, [cheque.id], "on 30 Nov the cheque was still uncleared");
    assert.equal(done.receipt.differenceMinor, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("matches one bank line to several book entries that add up to it, and frees them on unmatch", async () => {
  const { root, bank, ids, post } = await fixture();
  try {
    // Books: an EMI recorded as principal and interest; the bank shows one 21,000.00 debit.
    await post("loan-principal", "2026-11-05", ids["2000"], ids["1000"], 1500000);
    await post("loan-interest", "2026-11-05", ids["5100"], ids["1000"], 600000);
    const csv = "Date,Description,Amount\n2026-11-05,EMI LOAN,-21000.00";
    const statement = await bank.importStatement(owner, { bankAccountId: ids["1000"], csv, dateFormat: "YMD", openingBalanceMinor: 3000000, closingBalanceMinor: 900000 });
    const [line] = statement.lines;
    assert.deepEqual(bank.candidates(owner, statement.id, line.id), [], "no single journal equals the line");
    const options = bank.groupCandidates(owner, statement.id, line.id).map((entry) => [entry.description, entry.effectMinor]);
    assert.deepEqual(options.filter(([name]) => name.startsWith("loan")).sort(), [["loan-interest", -600000], ["loan-principal", -1500000]]);
    const ids2 = bank.groupCandidates(owner, statement.id, line.id).filter((entry) => entry.description.startsWith("loan")).map((entry) => entry.id);
    await assert.rejects(bank.matchGroup(owner, statement.id, line.id, [ids2[0]]), /2 to 20/);
    const supplierPayment = bank.groupCandidates(owner, statement.id, line.id).find((entry) => entry.description === "supplier-payment").id;
    await assert.rejects(bank.matchGroup(owner, statement.id, line.id, [ids2[0], supplierPayment]), /do not add up/);
    const matched = await bank.matchGroup(owner, statement.id, line.id, ids2);
    assert.deepEqual(matched.match.entryIds, ids2);
    assert.equal(bank.groupCandidates(owner, statement.id, line.id).some((entry) => ids2.includes(entry.id)), false, "grouped journals are used");
    await bank.unmatch(owner, statement.id, line.id);
    assert.equal(bank.groupCandidates(owner, statement.id, line.id).filter((entry) => ids2.includes(entry.id)).length, 2, "unmatch frees them");
  } finally { await rm(root, { recursive: true, force: true }); }
});
