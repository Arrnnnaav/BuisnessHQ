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

function validateLoadedState(state) {
  if (!state || state.schemaVersion !== SCHEMA_VERSION || !Array.isArray(state.ledgers)) throw new Error("Invalid ledger state");
  const owners = new Set();
  for (const ledger of state.ledgers) {
    assertOwner(ledger.ownerId);
    if (owners.has(ledger.ownerId) || typeof ledger.functionalCurrency !== "string" || !Array.isArray(ledger.accounts) || !Array.isArray(ledger.entries) || !Number.isSafeInteger(ledger.nextSequence) || ledger.nextSequence !== ledger.entries.length + 1) throw new Error("Invalid or duplicate ledger state");
    currencyDigits(ledger.functionalCurrency);
    owners.add(ledger.ownerId);
    const accountIds = new Set(); const accountCodes = new Set();
    for (const account of ledger.accounts) {
      if (!account?.id || accountIds.has(account.id) || accountCodes.has(account.code) || !ACCOUNT_TYPES.has(account.type) || typeof account.isActive !== "boolean") throw new Error("Invalid ledger account state");
      accountIds.add(account.id); accountCodes.add(account.code);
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

  async post(ownerId, input) {
    assertOwner(ownerId);
    return this.#commit((ledgers) => {
      const ledger = ledgerFor(ledgers, ownerId);
      if (!ledger) throw new Error("Ledger is not initialized");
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
        if (!account || !account.isActive) throw new Error("Every journal line requires an active owner account");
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
        if (existing.requestDigest !== requestDigest) throw Object.assign(new Error("Idempotency key already refers to a different journal"), { status: 409 });
        return existing;
      }
      const entry = {
        id: randomUUID(), ownerId, sequence: ledger.nextSequence, ...normalized, totalMinor: debitMinor,
        requestDigest, previousDigest: ledger.integrityHead, createdAt: this.clock(), createdBy: ownerId,
      };
      entry.integrityDigest = journalIntegrityDigest(entry, entry.previousDigest);
      ledger.entries.push(entry); ledger.nextSequence++; ledger.integrityHead = entry.integrityDigest; ledger.updatedAt = entry.createdAt;
      return entry;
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
}
