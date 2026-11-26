import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { currencyDigits } from "../data/quote-money.mjs";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";
import { journalIntegrityDigest, journalRequestDigest, verifyJournalChain } from "./ledger-integrity.mjs";

const ACCOUNT_TYPES = new Set(["asset", "liability", "equity", "revenue", "expense"]);
const SIDES = new Set(["debit", "credit"]);
const SCHEMA_VERSION = 1;
const clone = (value) => structuredClone(value);

function text(value, label, maximum) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) throw new Error(`${label} is required and must be at most ${maximum} characters`);
  return value.trim();
}

function date(value, label = "Accounting date") {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${label} must use YYYY-MM-DD`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new Error(`${label} is invalid`);
  return value;
}

function accountInput(input, { ownerId, now }) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Account details are required");
  const code = text(input.code, "Account code", 32).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{0,31}$/.test(code)) throw new Error("Account code may contain letters, numbers, dots, underscores and hyphens");
  if (!ACCOUNT_TYPES.has(input.type)) throw new Error("Choose a valid account type");
  return {
    id: randomUUID(),
    code,
    name: text(input.name, "Account name", 200),
    type: input.type,
    description: input.description == null || input.description === "" ? "" : text(input.description, "Account description", 1000),
    isActive: true,
    revision: 1,
    createdAt: now,
    createdBy: ownerId,
  };
}

function ledgerFor(ledgers, ownerId) {
  return ledgers.find((item) => item.ownerId === ownerId) ?? null;
}

function assertOwner(ownerId) {
  if (typeof ownerId !== "string" || !ownerId || ownerId.length > 200) throw new Error("A valid ledger owner is required");
}

function assertOpenPeriod(ledger, accountingDate) {
  if (ledger.periods.some((period) => accountingDate >= period.from && accountingDate <= period.to)) throw new Error("Accounting date is inside a locked accounting period");
}

function appendJournal(ledger, ownerId, input, now, { reversalOf = null, requireActiveAccounts = true } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Journal details are required");
  const normalized = {
    accountingDate: date(input.accountingDate),
    description: text(input.description, "Journal description", 1000),
    sourceReference: text(input.sourceReference, "Source reference", 200),
    idempotencyKey: text(input.idempotencyKey, "Idempotency key", 200),
    functionalCurrency: ledger.functionalCurrency,
  };
  if (!Array.isArray(input.lines) || input.lines.length < 2 || input.lines.length > 1000) throw new Error("A journal requires 2 to 1000 lines");
  const byId = new Map(ledger.accounts.map((account) => [account.id, account]));
  let debitMinor = 0; let creditMinor = 0;
  normalized.lines = input.lines.map((line, index) => {
    const account = byId.get(line?.accountId);
    if (!account) throw new Error("Every journal line requires an active owner account");
    if (!SIDES.has(line.side)) throw new Error("Journal side must be debit or credit");
    if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) throw new Error("Journal amounts must be positive whole minor units");
    if (line.side === "debit") debitMinor += line.amountMinor; else creditMinor += line.amountMinor;
    if (!Number.isSafeInteger(debitMinor) || !Number.isSafeInteger(creditMinor)) throw new Error("Journal amount is too large");
    return { lineNumber: index + 1, accountId: account.id, side: line.side, amountMinor: line.amountMinor };
  });
  if (debitMinor <= 0 || debitMinor !== creditMinor) throw new Error("Journal debits and credits must balance exactly");
  const requestDigest = journalRequestDigest(normalized);
  const existing = ledger.entries.find((entry) => entry.idempotencyKey === normalized.idempotencyKey);
  if (existing) {
    if (existing.requestDigest !== requestDigest || (existing.reversalOf ?? null) !== reversalOf) throw Object.assign(new Error("Idempotency key already refers to a different journal"), { status: 409 });
    return existing;
  }
  assertOpenPeriod(ledger, normalized.accountingDate);
  if (requireActiveAccounts && normalized.lines.some((line) => !byId.get(line.accountId).isActive)) throw new Error("Every journal line requires an active owner account");
  const entry = {
    id: randomUUID(), ownerId, sequence: ledger.nextSequence, ...normalized, totalMinor: debitMinor,
    requestDigest, previousDigest: ledger.integrityHead, createdAt: now, createdBy: ownerId,
    ...(reversalOf ? { reversalOf } : {}),
  };
  entry.integrityDigest = journalIntegrityDigest(entry, entry.previousDigest);
  ledger.entries.push(entry); ledger.nextSequence++; ledger.integrityHead = entry.integrityDigest; ledger.updatedAt = entry.createdAt;
  return entry;
}

function validateLoadedState(state) {
  if (!state || state.schemaVersion !== SCHEMA_VERSION || !Array.isArray(state.ledgers)) throw new Error("Invalid ledger state");
  const owners = new Set();
  for (const ledger of state.ledgers) {
    assertOwner(ledger.ownerId);
    if (owners.has(ledger.ownerId) || typeof ledger.functionalCurrency !== "string" || !Array.isArray(ledger.accounts) || !Array.isArray(ledger.periods) || !Array.isArray(ledger.entries) || !Number.isSafeInteger(ledger.nextSequence) || ledger.nextSequence !== ledger.entries.length + 1) throw new Error("Invalid or duplicate ledger state");
    currencyDigits(ledger.functionalCurrency);
    owners.add(ledger.ownerId);
    const accountIds = new Set(); const accountCodes = new Set();
    for (const account of ledger.accounts) {
      if (!account?.id || accountIds.has(account.id) || accountCodes.has(account.code) || !ACCOUNT_TYPES.has(account.type) || typeof account.isActive !== "boolean") throw new Error("Invalid ledger account state");
      accountIds.add(account.id); accountCodes.add(account.code);
    }
    for (const [index, period] of ledger.periods.entries()) {
      try { date(period?.from, "Period start"); date(period?.to, "Period end"); } catch { throw new Error("Invalid locked period state"); }
      if (period.from > period.to || typeof period.reason !== "string" || !period.reason || ledger.periods.some((other, otherIndex) => otherIndex < index && period.from <= other.to && period.to >= other.from)) throw new Error("Invalid locked period state");
    }
    const integrity = verifyJournalChain(ledger.entries, ledger.integrityHead ?? null);
    if (!integrity.valid) throw new Error(`Ledger integrity check failed at sequence ${integrity.sequence}`);
    const entryIds = new Set(); const idempotencyKeys = new Set();
    for (const entry of ledger.entries) {
      let debitMinor = 0; let creditMinor = 0;
      const invalidHeader = !entry?.id || entryIds.has(entry.id) || typeof entry.idempotencyKey !== "string" || !entry.idempotencyKey || idempotencyKeys.has(entry.idempotencyKey) || entry.ownerId !== ledger.ownerId || entry.functionalCurrency !== ledger.functionalCurrency || !Array.isArray(entry.lines) || entry.lines.length < 2 || entry.lines.length > 1000 || typeof entry.description !== "string" || !entry.description || typeof entry.sourceReference !== "string" || !entry.sourceReference;
      if (invalidHeader) throw new Error("Invalid ledger journal state");
      try { date(entry.accountingDate); } catch { throw new Error("Invalid ledger journal state"); }
      for (const [index, line] of entry.lines.entries()) {
        if (!accountIds.has(line?.accountId) || !SIDES.has(line.side) || line.lineNumber !== index + 1 || !Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) throw new Error("Invalid ledger journal state");
        if (line.side === "debit") debitMinor += line.amountMinor; else creditMinor += line.amountMinor;
        if (!Number.isSafeInteger(debitMinor) || !Number.isSafeInteger(creditMinor)) throw new Error("Invalid ledger journal state");
      }
      if (debitMinor <= 0 || debitMinor !== creditMinor || entry.totalMinor !== debitMinor || entry.requestDigest !== journalRequestDigest(entry)) throw new Error("Invalid ledger journal state");
      entryIds.add(entry.id); idempotencyKeys.add(entry.idempotencyKey);
    }
    for (const entry of ledger.entries) if (entry.reversalOf && (!entryIds.has(entry.reversalOf) || ledger.entries.find((item) => item.id === entry.reversalOf)?.reversalOf || ledger.entries.filter((item) => item.reversalOf === entry.reversalOf).length !== 1)) throw new Error("Invalid ledger reversal state");
  }
  return state;
}

export class LedgerStore {
  #pending = Promise.resolve();

  constructor({ stateFile, writeState = writeJsonAtomically, clock = () => new Date().toISOString() } = {}) {
    this.stateFile = stateFile;
    this.writeState = writeState;
    this.clock = clock;
    this.ledgers = [];
  }

  async load() {
    if (!this.stateFile) return [];
    try {
      const state = validateLoadedState(JSON.parse(await readFile(this.stateFile, "utf8")));
      this.ledgers = clone(state.ledgers);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return clone(this.ledgers);
  }

  #commit(change) {
    const pending = this.#pending.catch(() => {}).then(async () => {
      const ledgers = clone(this.ledgers);
      const result = change(ledgers);
      if (this.stateFile) await this.writeState(this.stateFile, { schemaVersion: SCHEMA_VERSION, ledgers });
      this.ledgers = ledgers;
      return clone(result);
    });
    this.#pending = pending;
    return pending;
  }

  async initialize(ownerId, { functionalCurrency, accounts = [] } = {}) {
    assertOwner(ownerId);
    currencyDigits(functionalCurrency);
    if (!Array.isArray(accounts) || accounts.length < 2 || accounts.length > 500) throw new Error("A ledger requires 2 to 500 accounts");
    return this.#commit((ledgers) => {
      const existing = ledgerFor(ledgers, ownerId);
      if (existing) {
        if (existing.functionalCurrency !== functionalCurrency) throw new Error(`Ledger already uses ${existing.functionalCurrency}`);
        return existing;
      }
      const now = this.clock();
      const normalized = accounts.map((input) => accountInput(input, { ownerId, now }));
      if (new Set(normalized.map((item) => item.code)).size !== normalized.length) throw new Error("Account codes must be unique");
      const ledger = { ownerId, functionalCurrency, accounts: normalized.sort((a, b) => a.code.localeCompare(b.code)), periods: [], entries: [], nextSequence: 1, integrityHead: null, createdAt: now, updatedAt: now };
      ledgers.push(ledger);
      return ledger;
    });
  }

  async createAccount(ownerId, input) {
    assertOwner(ownerId);
    return this.#commit((ledgers) => {
      const ledger = ledgerFor(ledgers, ownerId);
      if (!ledger) throw new Error("Ledger is not initialized");
      const account = accountInput(input, { ownerId, now: this.clock() });
      if (ledger.accounts.some((item) => item.code === account.code)) throw Object.assign(new Error(`Account code ${account.code} already exists`), { status: 409 });
      ledger.accounts.push(account); ledger.accounts.sort((a, b) => a.code.localeCompare(b.code)); ledger.updatedAt = this.clock();
      return account;
    });
  }

  listAccounts(ownerId, { includeInactive = false } = {}) {
    assertOwner(ownerId);
    const ledger = ledgerFor(this.ledgers, ownerId);
    return clone((ledger?.accounts ?? []).filter((item) => includeInactive || item.isActive).sort((a, b) => a.code.localeCompare(b.code)));
  }

  assertPostingAllowed(ownerId, { accountingDate, accountIds } = {}) {
    assertOwner(ownerId);
    const ledger = ledgerFor(this.ledgers, ownerId);
    if (!ledger) throw new Error("Ledger is not initialized");
    const postingDate = date(accountingDate, "Accounting date");
    if (!Array.isArray(accountIds) || accountIds.length < 2 || accountIds.some((accountId) => typeof accountId !== "string")) throw new Error("Posting accounts are required");
    assertOpenPeriod(ledger, postingDate);
    const byId = new Map(ledger.accounts.map((account) => [account.id, account]));
    if (accountIds.some((accountId) => !byId.get(accountId)?.isActive)) throw new Error("Every journal line requires an active owner account");
    return true;
  }

  assertAccountingDateOpen(ownerId, accountingDate) {
    assertOwner(ownerId); const ledger = ledgerFor(this.ledgers, ownerId);
    if (!ledger) throw new Error("Ledger is not initialized");
    assertOpenPeriod(ledger, date(accountingDate, "Accounting date")); return true;
  }

  async setAccountActive(ownerId, accountId, isActive) {
    assertOwner(ownerId);
    if (typeof isActive !== "boolean") throw new Error("Account active status must be true or false");
    return this.#commit((ledgers) => {
      const ledger = ledgerFor(ledgers, ownerId);
      if (!ledger) throw new Error("Ledger is not initialized");
      const account = ledger.accounts.find((item) => item.id === accountId);
      if (!account) throw new Error("Account was not found");
      if (account.isActive === isActive) return account;
      const now = this.clock();
      account.isActive = isActive; account.revision++; account.updatedAt = now; account.updatedBy = ownerId; ledger.updatedAt = now;
      return account;
    });
  }

  async lockPeriod(ownerId, input) {
    assertOwner(ownerId);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Locked period details are required");
    const from = date(input.from, "Period start"); const to = date(input.to, "Period end");
    if (from > to) throw new Error("Period start must be on or before period end");
    const reason = text(input.reason, "Lock reason", 500);
    return this.#commit((ledgers) => {
      const ledger = ledgerFor(ledgers, ownerId);
      if (!ledger) throw new Error("Ledger is not initialized");
      if (ledger.periods.some((period) => from <= period.to && to >= period.from)) throw new Error("Locked period overlaps an existing locked period");
      const now = this.clock();
      const period = { id: randomUUID(), from, to, reason, lockedAt: now, lockedBy: ownerId };
      ledger.periods.push(period); ledger.periods.sort((a, b) => a.from.localeCompare(b.from)); ledger.updatedAt = now;
      return period;
    });
  }

  async post(ownerId, input) {
    assertOwner(ownerId);
    return this.#commit((ledgers) => {
      const ledger = ledgerFor(ledgers, ownerId);
      if (!ledger) throw new Error("Ledger is not initialized");
      return appendJournal(ledger, ownerId, input, this.clock());
    });
  }

  async reverse(ownerId, entryId, input) {
    assertOwner(ownerId);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Reversal details are required");
    const accountingDate = date(input.accountingDate); const reason = text(input.reason, "Reversal reason", 500); const idempotencyKey = text(input.idempotencyKey, "Idempotency key", 200);
    return this.#commit((ledgers) => {
      const ledger = ledgerFor(ledgers, ownerId);
      if (!ledger) throw new Error("Ledger is not initialized");
      const original = ledger.entries.find((entry) => entry.id === entryId);
      if (!original) throw new Error("Journal was not found");
      if (original.reversalOf) throw new Error("A reversal cannot reverse a reversal");
      if (accountingDate < original.accountingDate) throw new Error("A reversal cannot be dated before the original journal");
      const reversalInput = {
        accountingDate,
        description: `Reversal: ${reason}`,
        sourceReference: `reversal:${original.id}`,
        idempotencyKey,
        lines: original.lines.map((line) => ({ accountId: line.accountId, side: line.side === "debit" ? "credit" : "debit", amountMinor: line.amountMinor })),
      };
      const prior = ledger.entries.find((entry) => entry.reversalOf === original.id);
      if (prior && prior.idempotencyKey !== idempotencyKey) throw Object.assign(new Error("Journal is already reversed"), { status: 409 });
      return appendJournal(ledger, ownerId, reversalInput, this.clock(), { reversalOf: original.id, requireActiveAccounts: false });
    });
  }

  listEntries(ownerId, { accountId, from, to, cursor = 0, limit = 100 } = {}) {
    assertOwner(ownerId);
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error("Entry cursor must be a nonnegative sequence");
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new Error("Entry limit must be from 1 to 500");
    if (from) date(from, "From date"); if (to) date(to, "To date");
    const ledger = ledgerFor(this.ledgers, ownerId);
    let entries = ledger?.entries ?? [];
    entries = entries.filter((entry) => entry.sequence > cursor && (!accountId || entry.lines.some((line) => line.accountId === accountId)) && (!from || entry.accountingDate >= from) && (!to || entry.accountingDate <= to));
    const data = entries.slice(0, limit); const nextCursor = entries.length > limit ? data.at(-1).sequence : null;
    return clone({ data, nextCursor });
  }

  trialBalance(ownerId, { through } = {}) {
    assertOwner(ownerId);
    if (through) date(through, "Through date");
    const ledger = ledgerFor(this.ledgers, ownerId);
    if (!ledger) return { functionalCurrency: null, through: through ?? null, accounts: [], totalDebitsMinor: 0, totalCreditsMinor: 0, isBalanced: true };
    const totals = new Map(ledger.accounts.map((account) => [account.id, { ...account, debitMinor: 0, creditMinor: 0 }]));
    for (const entry of ledger.entries) if (!through || entry.accountingDate <= through) for (const line of entry.lines) totals.get(line.accountId)[`${line.side}Minor`] += line.amountMinor;
    const accounts = [...totals.values()].map((account) => ({ ...account, balanceMinor: account.debitMinor - account.creditMinor })).sort((a, b) => a.code.localeCompare(b.code));
    const totalDebitsMinor = accounts.reduce((sum, account) => sum + account.debitMinor, 0);
    const totalCreditsMinor = accounts.reduce((sum, account) => sum + account.creditMinor, 0);
    return clone({ functionalCurrency: ledger.functionalCurrency, through: through ?? null, accounts, totalDebitsMinor, totalCreditsMinor, isBalanced: totalDebitsMinor === totalCreditsMinor });
  }

  verifyIntegrity(ownerId) {
    assertOwner(ownerId);
    const ledger = ledgerFor(this.ledgers, ownerId);
    if (!ledger) return { valid: false, reason: "Ledger not found" };
    return clone(verifyJournalChain(ledger.entries, ledger.integrityHead));
  }

  exportData(ownerId) {
    assertOwner(ownerId);
    const ledger = ledgerFor(this.ledgers, ownerId);
    if (!ledger) return null;
    return clone({ functionalCurrency: ledger.functionalCurrency, accounts: ledger.accounts, periods: ledger.periods, entries: ledger.entries, integrity: verifyJournalChain(ledger.entries, ledger.integrityHead) });
  }
}
