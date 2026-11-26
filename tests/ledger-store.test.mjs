import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { journalIntegrityDigest } from "../core/accounting/ledger-integrity.mjs";
import { LedgerStore } from "../core/accounting/ledger-store.mjs";

const owner = "owner-ledger-a";
const accounts = [
  { code: "1000", name: "Cash", type: "asset" },
  { code: "3000", name: "Owner equity", type: "equity" },
  { code: "4000", name: "Sales", type: "revenue" },
];

async function fixture(options = {}) {
  const root = await mkdtemp(join(tmpdir(), "businessos-ledger-"));
  const stateFile = join(root, "ledger.json");
  const store = new LedgerStore({ stateFile, ...options });
  await store.load();
  const initialized = await store.initialize(owner, { functionalCurrency: "INR", accounts });
  return { root, stateFile, store, initialized };
}

const sale = (initialized, overrides = {}) => ({
  accountingDate: "2026-11-26",
  description: "Cash sale",
  sourceReference: "sale:1",
  idempotencyKey: "sale:1:post",
  lines: [
    { accountId: initialized.accounts.find((item) => item.code === "1000").id, side: "debit", amountMinor: 12500 },
    { accountId: initialized.accounts.find((item) => item.code === "4000").id, side: "credit", amountMinor: 12500 },
  ],
  ...overrides,
});

test("initializes an owner ledger and returns detached account snapshots", async () => {
  const { root, store, initialized } = await fixture();
  try {
    assert.equal(initialized.functionalCurrency, "INR");
    assert.deepEqual(initialized.accounts.map((item) => item.code), ["1000", "3000", "4000"]);
    initialized.accounts[0].name = "Changed outside";
    assert.equal(store.listAccounts(owner)[0].name, "Cash");
    assert.deepEqual(store.listAccounts("another-owner"), []);
    await assert.rejects(() => store.initialize(owner, { functionalCurrency: "USD", accounts }), /already uses INR/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("creates unique owner accounts and never exposes them across tenants", async () => {
  const { root, store } = await fixture();
  try {
    const expense = await store.createAccount(owner, { code: "5000", name: "Supplies", type: "expense", description: "Operating supplies" });
    assert.equal(expense.revision, 1);
    assert.equal(store.listAccounts(owner).length, 4);
    assert.deepEqual(store.listAccounts("another-owner"), []);
    await assert.rejects(() => store.createAccount(owner, { code: " 5000 ", name: "Duplicate", type: "expense" }), /already exists/);
    await assert.rejects(() => store.createAccount(owner, { code: "5001", name: "Invalid", type: "cash" }), /account type/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("posts balanced journals exactly once and produces a balanced trial balance", async () => {
  const { root, store, initialized } = await fixture();
  try {
    const input = sale(initialized);
    const first = await store.post(owner, input);
    const replay = await store.post(owner, structuredClone(input));
    assert.equal(first.id, replay.id);
    assert.equal(first.sequence, 1);
    assert.equal(first.totalMinor, 12500);
    assert.match(first.integrityDigest, /^[a-f0-9]{64}$/);
    assert.equal(store.listEntries(owner).data.length, 1);
    await assert.rejects(() => store.post(owner, { ...input, description: "Different intent" }), (error) => error.status === 409);
    const balance = store.trialBalance(owner, { through: "2026-12-31" });
    assert.equal(balance.totalDebitsMinor, 12500);
    assert.equal(balance.totalCreditsMinor, 12500);
    assert.equal(balance.isBalanced, true);
    assert.equal(balance.accounts.find((item) => item.code === "1000").debitMinor, 12500);
    assert.equal(balance.accounts.find((item) => item.code === "4000").creditMinor, 12500);
    assert.equal(store.verifyIntegrity(owner).valid, true);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects invalid journals without changing ledger state", async () => {
  const { root, store, initialized } = await fixture();
  try {
    const valid = sale(initialized);
    const cases = [
      { ...valid, idempotencyKey: "bad:unbalanced", lines: [{ ...valid.lines[0] }, { ...valid.lines[1], amountMinor: 12499 }] },
      { ...valid, idempotencyKey: "bad:negative", lines: [{ ...valid.lines[0], amountMinor: -1 }, valid.lines[1]] },
      { ...valid, idempotencyKey: "bad:fraction", lines: [{ ...valid.lines[0], amountMinor: 1.5 }, valid.lines[1]] },
      { ...valid, idempotencyKey: "bad:single", lines: [valid.lines[0]] },
      { ...valid, idempotencyKey: "bad:account", lines: [{ ...valid.lines[0], accountId: "foreign" }, valid.lines[1]] },
      { ...valid, idempotencyKey: "bad:date", accountingDate: "26/11/2026" },
    ];
    for (const input of cases) await assert.rejects(() => store.post(owner, input));
    await assert.rejects(() => store.post("another-owner", valid));
    assert.equal(store.listEntries(owner).data.length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("serializes concurrent postings and preserves ordered history across restart", async () => {
  const { root, stateFile, store, initialized } = await fixture();
  try {
    const posted = await Promise.all(Array.from({ length: 12 }, (_, index) => store.post(owner, sale(initialized, {
      sourceReference: `sale:${index + 1}`,
      idempotencyKey: `sale:${index + 1}:post`,
      description: `Cash sale ${index + 1}`,
    }))));
    assert.deepEqual(posted.map((entry) => entry.sequence).sort((a, b) => a - b), Array.from({ length: 12 }, (_, index) => index + 1));
    const reloaded = new LedgerStore({ stateFile });
    await reloaded.load();
    assert.equal(reloaded.listEntries(owner, { limit: 5 }).data.length, 5);
    assert.equal(reloaded.listEntries(owner).data.length, 12);
    assert.equal(reloaded.trialBalance(owner).totalDebitsMinor, 150000);
    assert.equal(reloaded.verifyIntegrity(owner).valid, true);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("does not advance memory when persistence fails", async () => {
  let fail = false;
  const writeState = async (file, value) => {
    if (fail) throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    await writeFile(file, JSON.stringify(value), "utf8");
  };
  const { root, store, initialized } = await fixture({ writeState });
  try {
    fail = true;
    await assert.rejects(() => store.post(owner, sale(initialized)), /disk full/);
    assert.equal(store.listEntries(owner).data.length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("fails closed when persisted journal history is tampered", async () => {
  const { root, stateFile, store, initialized } = await fixture();
  try {
    await store.post(owner, sale(initialized));
    const state = JSON.parse(await readFile(stateFile, "utf8"));
    state.ledgers[0].entries[0].lines[0].amountMinor = 999;
    await writeFile(stateFile, JSON.stringify(state), "utf8");
    const tampered = new LedgerStore({ stateFile });
    await assert.rejects(() => tampered.load(), /integrity check failed at sequence 1/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects malformed journal state even if its integrity digest is recomputed", async () => {
  const { root, stateFile, store, initialized } = await fixture();
  try {
    await store.post(owner, sale(initialized));
    const state = JSON.parse(await readFile(stateFile, "utf8"));
    const entry = state.ledgers[0].entries[0];
    entry.lines[0].side = "sideways";
    entry.integrityDigest = journalIntegrityDigest(entry, null);
    state.ledgers[0].integrityHead = entry.integrityDigest;
    await writeFile(stateFile, JSON.stringify(state), "utf8");
    const malformed = new LedgerStore({ stateFile });
    await assert.rejects(() => malformed.load(), /Invalid ledger journal state/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
