import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";
import { splitRow } from "../data/catalog-import.mjs";
import { currencyDigits } from "../data/quote-money.mjs";

// Bank reconciliation (SPEC-bank-reconciliation.md). A statement is imported once, each
// line is matched by the owner to exactly one ledger journal on the bank account, and a
// completed statement becomes an immutable receipt. Nothing here infers that money moved:
// every match and every adjustment journal is an explicit owner action.

const SCHEMA_VERSION = 1;
const MAX_LINES = 5000;
const SUGGEST_WINDOW_DAYS = 7;
const DATE_FORMATS = new Set(["DMY", "YMD", "MDY"]);
const clone = (value) => structuredClone(value);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const sha256 = (value) => createHash("sha256").update(typeof value === "string" ? value : JSON.stringify(value)).digest("hex");
const assertOwner = (ownerId) => { if (typeof ownerId !== "string" || !ownerId || ownerId.length > 200) fail("A valid owner is required"); };
const ownerState = (owners, ownerId) => owners.find((owner) => owner.ownerId === ownerId) ?? null;
const isoDate = (year, month, day) => {
  const value = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
};
const daysApart = (left, right) => Math.abs(Date.parse(`${left}T00:00:00Z`) - Date.parse(`${right}T00:00:00Z`)) / 86_400_000;
const minorInteger = (value, label) => { if (!Number.isSafeInteger(value)) fail(`${label} must be a whole number of minor units`); return value; };

const COLUMNS = {
  date: ["date", "txndate", "transactiondate", "valuedate", "postingdate", "trandate"],
  description: ["description", "narration", "details", "particulars", "remarks", "transactiondetails", "transactionremarks"],
  amount: ["amount", "amt", "transactionamount"],
  debit: ["debit", "withdrawal", "withdrawals", "withdrawalamt", "withdrawalamount", "debitamount", "dr", "paidout", "moneyout"],
  credit: ["credit", "deposit", "deposits", "depositamt", "depositamount", "creditamount", "cr", "paidin", "moneyin"],
  reference: ["reference", "ref", "refno", "chequeno", "chqno", "chqrefno", "utr", "transactionid", "referenceno"],
};
const normalizeHeader = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function parseStatementDate(value, format = "DMY") {
  const text = String(value ?? "").trim();
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return isoDate(iso[1], iso[2], iso[3]);
  const parts = text.match(/^(\d{1,4})[/.\- ](\d{1,2}|[A-Za-z]{3})[/.\- ](\d{2,4})$/);
  if (!parts) return null;
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const month = (token) => /^\d+$/.test(token) ? Number(token) : months.indexOf(token.toLowerCase()) + 1;
  const year = (token) => token.length === 2 ? 2000 + Number(token) : Number(token);
  if (format === "YMD") return isoDate(year(parts[1]), month(parts[2]), Number(parts[3]));
  if (format === "MDY" && /^\d+$/.test(parts[2])) return isoDate(year(parts[3]), Number(parts[1]), Number(parts[2]));
  return isoDate(year(parts[3]), month(parts[2]), Number(parts[1]));
}

// "1,234.50", "₹ 1,234.50", "(12.00)", "-12", "12.00 Dr" → signed minor units. Blank → null.
export function parseStatementAmount(value, digits) {
  let text = String(value ?? "").trim();
  if (!text || text === "-") return null;
  let sign = 1;
  if (/^\(.*\)$/.test(text)) { sign = -1; text = text.slice(1, -1); }
  if (/\s*dr\.?$/i.test(text)) { sign = -sign; text = text.replace(/\s*dr\.?$/i, ""); } else text = text.replace(/\s*cr\.?$/i, "");
  text = text.replace(/[^\d.-]/g, "");
  if (text.startsWith("-")) { sign = -sign; text = text.slice(1); }
  const match = text.match(/^(\d+)(?:\.(\d+))?$/);
  if (!match || (match[2]?.length ?? 0) > digits) fail(`Amount "${value}" is not a valid amount`);
  const minor = Number(match[1]) * 10 ** digits + Number((match[2] ?? "").padEnd(digits, "0") || 0);
  if (!Number.isSafeInteger(minor)) fail(`Amount "${value}" is too large`);
  return sign * minor;
}

export function parseStatementCsv(content, { digits = 2, dateFormat = "DMY" } = {}) {
  if (!DATE_FORMATS.has(dateFormat)) fail("Date order must be DMY, YMD or MDY");
  const rows = String(content ?? "").trimStart() /* also drops an Excel byte-order mark */.split(/\r?\n/).filter((line) => line.trim()).map(splitRow);
  // Bank exports often start with account details; the header is the first row naming a
  // date column and a description column.
  const headerIndex = rows.slice(0, 30).findIndex((row) => { const names = row.map(normalizeHeader); return COLUMNS.date.some((name) => names.includes(name)) && COLUMNS.description.some((name) => names.includes(name)); });
  if (headerIndex < 0) fail("Could not find the header row. The statement needs a date column and a description (or narration) column.");
  const names = rows[headerIndex].map(normalizeHeader);
  const column = (kind) => names.findIndex((name) => COLUMNS[kind].includes(name));
  const at = { date: column("date"), description: column("description"), amount: column("amount"), debit: column("debit"), credit: column("credit"), reference: column("reference") };
  if (at.amount < 0 && (at.debit < 0 || at.credit < 0)) fail("The statement needs an amount column, or both withdrawal (debit) and deposit (credit) columns.");
  const lines = [];
  for (const [offset, row] of rows.slice(headerIndex + 1).entries()) {
    const rowNumber = headerIndex + offset + 2;
    const rawDate = row[at.date]?.trim();
    if (!rawDate) continue; // footers and blank separators
    const date = parseStatementDate(rawDate, dateFormat);
    if (!date) { if (lines.length && !/\d/.test(rawDate)) continue; fail(`Row ${rowNumber}: "${rawDate}" is not a date in ${dateFormat} order`); }
    let amountMinor;
    if (at.amount >= 0) amountMinor = parseStatementAmount(row[at.amount], digits);
    else {
      const debit = parseStatementAmount(row[at.debit], digits); const credit = parseStatementAmount(row[at.credit], digits);
      if (debit && credit) fail(`Row ${rowNumber} has both a withdrawal and a deposit`);
      amountMinor = credit ? Math.abs(credit) : debit ? -Math.abs(debit) : null;
    }
    if (!amountMinor) fail(`Row ${rowNumber} has no amount`);
    const description = String(row[at.description] ?? "").trim().slice(0, 500) || "Bank transaction";
    lines.push({ date, description, reference: at.reference >= 0 ? String(row[at.reference] ?? "").trim().slice(0, 200) : "", amountMinor });
    if (lines.length > MAX_LINES) fail(`A statement can have at most ${MAX_LINES} lines`);
  }
  if (!lines.length) fail("The statement has no transactions");
  return lines;
}

// Money into the bank account is a debit to that asset account.
const bankEffect = (entry, accountId) => entry.lines.reduce((sum, line) => line.accountId !== accountId ? sum : sum + (line.side === "debit" ? line.amountMinor : -line.amountMinor), 0);

function validateState(state) {
  if (!state || state.schemaVersion !== SCHEMA_VERSION || !Array.isArray(state.owners)) fail("Invalid bank reconciliation state");
  const owners = new Set();
  for (const owner of state.owners) {
    assertOwner(owner?.ownerId);
    if (owners.has(owner.ownerId) || !Array.isArray(owner.statements)) fail("Invalid bank reconciliation owner state");
    owners.add(owner.ownerId);
    const used = new Set();
    for (const statement of owner.statements) {
      if (!statement?.id || statement.ownerId !== owner.ownerId || !Array.isArray(statement.lines) || !["open", "reconciled"].includes(statement.status)) fail("Invalid bank statement state");
      const total = statement.lines.reduce((sum, line) => sum + line.amountMinor, 0);
      if (total !== statement.closingBalanceMinor - statement.openingBalanceMinor) fail("Invalid bank statement balance state");
      for (const line of statement.lines) {
        if (line.match?.status === "matched") for (const id of matchIds(line.match)) { if (used.has(id)) fail("A journal is matched to two statement lines"); used.add(id); }
      }
      if (statement.status === "reconciled" && (!statement.receipt || statement.receipt.receiptDigest !== sha256(receiptBody(statement.receipt)))) fail("Invalid bank reconciliation receipt");
    }
  }
  return state;
}

const receiptBody = ({ receiptDigest, ...body }) => body;

// Journals a statement line is matched to: one, or several for a grouped match.
const matchIds = (match) => match?.entryIds ?? (match?.entryId ? [match.entryId] : []);

export class BankReconciliationStore {
  #pending = Promise.resolve();

  constructor({ stateFile, ledger, writeState = writeJsonAtomically, clock = () => new Date().toISOString() } = {}) {
    if (!ledger) throw new Error("Bank reconciliation requires a ledger");
    this.stateFile = stateFile; this.ledger = ledger; this.writeState = writeState; this.clock = clock; this.owners = [];
  }

  async load() {
    if (!this.stateFile) return [];
    try { this.owners = clone(validateState(JSON.parse(await readFile(this.stateFile, "utf8"))).owners); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    return clone(this.owners);
  }

  #commit(change) {
    const pending = this.#pending.catch(() => {}).then(async () => {
      const owners = clone(this.owners); const result = change(owners);
      if (this.stateFile) await this.writeState(this.stateFile, { schemaVersion: SCHEMA_VERSION, owners });
      this.owners = owners; return clone(result);
    });
    this.#pending = pending; return pending;
  }

  #bankAccount(ownerId, accountId) {
    const account = this.ledger.listAccounts(ownerId, { includeInactive: true }).find((item) => item.id === accountId);
    if (!account || account.type !== "asset") fail("Choose a bank account from your chart of accounts (an asset account)");
    return account;
  }

  // Every journal touching the bank account, minus reversed pairs (a reversed payment never
  // reached the bank, so neither half may satisfy a statement line).
  // `through` limits which reversals count: a payment reversed after the statement end was
  // still a real uncleared payment on that date.
  #bankEntries(ownerId, accountId, { through } = {}) {
    const entries = []; let cursor = 0;
    do { const page = this.ledger.listEntries(ownerId, { accountId, cursor, limit: 500 }); entries.push(...page.data); cursor = page.nextCursor; } while (cursor);
    const reversed = new Set(entries.filter((entry) => entry.reversalOf && (!through || entry.accountingDate <= through)).map((entry) => entry.reversalOf));
    return entries.map((entry) => ({ id: entry.id, accountingDate: entry.accountingDate, description: entry.description, sourceReference: entry.sourceReference, idempotencyKey: entry.idempotencyKey, effectMinor: bankEffect(entry, accountId), excluded: Boolean(entry.reversalOf) || reversed.has(entry.id) }));
  }

  // Lines whose matched journal has since been reversed in Accounting. They no longer clear
  // the bank line, so they count as unmatched and may be matched or recorded again.
  #staleLines(ownerId, statement) {
    const excluded = new Set(this.#bankEntries(ownerId, statement.bankAccountId).filter((entry) => entry.excluded).map((entry) => entry.id));
    return new Set(statement.lines.filter((line) => line.match?.status === "matched" && matchIds(line.match).some((id) => excluded.has(id))).map((line) => line.id));
  }

  #used(owner) { return new Set(owner.statements.flatMap((statement) => statement.lines).flatMap((line) => matchIds(line.match))); }

  #find(owners, ownerId, statementId, { open = true } = {}) {
    const statement = ownerState(owners, ownerId)?.statements.find((item) => item.id === statementId);
    if (!statement) fail("Statement not found", 404);
    if (open && statement.status !== "open") fail("This statement is already reconciled and cannot change", 409);
    return statement;
  }

  async importStatement(ownerId, input = {}) {
    assertOwner(ownerId);
    const account = this.#bankAccount(ownerId, input.bankAccountId);
    if (!account.isActive) fail("The bank account is inactive");
    const currency = this.ledger.trialBalance(ownerId).functionalCurrency; if (!currency) fail("Set up accounting before reconciling a bank account");
    const opening = minorInteger(input.openingBalanceMinor, "Opening balance"); const closing = minorInteger(input.closingBalanceMinor, "Closing balance");
    const parsed = parseStatementCsv(input.csv, { digits: currencyDigits(currency), dateFormat: input.dateFormat ?? "DMY" });
    const total = parsed.reduce((sum, line) => sum + line.amountMinor, 0);
    if (total !== closing - opening) fail(`The transactions add up to ${total} but closing minus opening is ${closing - opening} (minor units). Check the balances or the file.`);
    const dates = parsed.map((line) => line.date).sort();
    const statementDigest = sha256({ bankAccountId: account.id, opening, closing, lines: parsed });
    return this.#commit((owners) => {
      let owner = ownerState(owners, ownerId);
      if (!owner) { owner = { ownerId, statements: [] }; owners.push(owner); }
      if (owner.statements.some((statement) => statement.bankAccountId === account.id && statement.statementDigest === statementDigest)) fail("This statement was already imported", 409);
      const statement = {
        id: randomUUID(), ownerId, bankAccountId: account.id, name: String(input.name ?? "").trim().slice(0, 120) || `${account.name} statement`,
        currency, from: dates[0], to: dates.at(-1), openingBalanceMinor: opening, closingBalanceMinor: closing, statementDigest,
        status: "open", importedAt: this.clock(), lines: parsed.map((line) => ({ id: randomUUID(), ...line, match: null })),
      };
      owner.statements.push(statement);
      return statement;
    });
  }

  listStatements(ownerId) {
    assertOwner(ownerId);
    return clone((ownerState(this.owners, ownerId)?.statements ?? []).map((statement) => {
      const stale = statement.status === "open" ? this.#staleLines(ownerId, statement) : new Set();
      const { lines, ...summary } = statement;
      return { ...summary, lineCount: lines.length, matchedCount: lines.filter((line) => line.match?.status === "matched" && !stale.has(line.id)).length };
    }));
  }

  statement(ownerId, statementId) {
    assertOwner(ownerId);
    const statement = clone(this.#find(this.owners, ownerId, statementId, { open: false }));
    if (statement.status === "open") { const stale = this.#staleLines(ownerId, statement); for (const line of statement.lines) if (stale.has(line.id)) line.match.reversed = true; }
    return statement;
  }

  // Ledger journals that could satisfy this line: same signed amount, not used anywhere.
  candidates(ownerId, statementId, lineId) {
    assertOwner(ownerId);
    const statement = this.#find(this.owners, ownerId, statementId, { open: false });
    const line = statement.lines.find((item) => item.id === lineId); if (!line) fail("Statement line not found", 404);
    const used = this.#used(ownerState(this.owners, ownerId));
    return this.#bankEntries(ownerId, statement.bankAccountId).filter((entry) => !entry.excluded && !used.has(entry.id) && entry.effectMinor === line.amountMinor)
      .sort((left, right) => daysApart(left.accountingDate, line.date) - daysApart(right.accountingDate, line.date));
  }

  // Proposals only. Closest date first; a journal is offered to at most one line.
  suggestions(ownerId, statementId) {
    assertOwner(ownerId);
    const statement = this.#find(this.owners, ownerId, statementId, { open: false });
    const taken = this.#used(ownerState(this.owners, ownerId));
    const entries = this.#bankEntries(ownerId, statement.bankAccountId).filter((entry) => !entry.excluded && !taken.has(entry.id));
    const pairs = [];
    const stale = this.#staleLines(ownerId, statement);
    for (const line of statement.lines.filter((item) => !item.match || stale.has(item.id))) {
      for (const entry of entries) {
        const gap = daysApart(entry.accountingDate, line.date);
        if (entry.effectMinor === line.amountMinor && gap <= SUGGEST_WINDOW_DAYS) pairs.push({ line, entry, gap });
      }
    }
    pairs.sort((left, right) => left.gap - right.gap || left.line.date.localeCompare(right.line.date));
    const lines = new Set(); const used = new Set(); const out = [];
    for (const { line, entry, gap } of pairs) {
      if (lines.has(line.id) || used.has(entry.id)) continue;
      lines.add(line.id); used.add(entry.id);
      out.push({ lineId: line.id, entryId: entry.id, daysApart: gap, entryDescription: entry.description, entryDate: entry.accountingDate });
    }
    return out;
  }

  async match(ownerId, statementId, lineId, entryId) {
    assertOwner(ownerId);
    const statement = this.#find(this.owners, ownerId, statementId);
    const line = statement.lines.find((item) => item.id === lineId); if (!line) fail("Statement line not found", 404);
    const entry = this.#bankEntries(ownerId, statement.bankAccountId).find((item) => item.id === entryId);
    if (!entry) fail("That journal does not touch this bank account", 404);
    if (entry.excluded) fail("A reversed journal (or its reversal) cannot match a bank line");
    if (entry.effectMinor !== line.amountMinor) fail("The journal amount does not equal the statement line");
    const stale = this.#staleLines(ownerId, statement);
    return this.#commit((owners) => {
      const current = this.#find(owners, ownerId, statementId); const target = current.lines.find((item) => item.id === lineId);
      if (target.match && !stale.has(target.id)) fail("This line is already matched; unmatch it first", 409);
      if (this.#used(ownerState(owners, ownerId)).has(entryId)) fail("That journal is already matched to another bank line", 409);
      target.match = { status: "matched", kind: "journal", entryId, matchedAt: this.clock() };
      return target;
    });
  }

  // One bank line can stand for several book entries (a batch deposit, a card settlement, an
  // EMI booked as two journals). Offer unused entries on the same side of the bank, smaller than
  // the line, within a month; the owner ticks the ones that add up to it.
  groupCandidates(ownerId, statementId, lineId) {
    assertOwner(ownerId);
    const statement = this.#find(this.owners, ownerId, statementId, { open: false });
    const line = statement.lines.find((item) => item.id === lineId); if (!line) fail("Statement line not found", 404);
    const used = this.#used(ownerState(this.owners, ownerId));
    return this.#bankEntries(ownerId, statement.bankAccountId).filter((entry) => !entry.excluded && !used.has(entry.id) && Math.sign(entry.effectMinor) === Math.sign(line.amountMinor) && Math.abs(entry.effectMinor) < Math.abs(line.amountMinor) && daysApart(entry.accountingDate, line.date) <= 31)
      .sort((left, right) => daysApart(left.accountingDate, line.date) - daysApart(right.accountingDate, line.date)).slice(0, 50);
  }

  async matchGroup(ownerId, statementId, lineId, entryIds) {
    assertOwner(ownerId);
    if (!Array.isArray(entryIds) || entryIds.length < 2 || entryIds.length > 20 || new Set(entryIds).size !== entryIds.length) fail("Choose from 2 to 20 different journals");
    const statement = this.#find(this.owners, ownerId, statementId);
    const line = statement.lines.find((item) => item.id === lineId); if (!line) fail("Statement line not found", 404);
    const entries = this.#bankEntries(ownerId, statement.bankAccountId); let sum = 0;
    for (const id of entryIds) { const entry = entries.find((item) => item.id === id); if (!entry) fail("A chosen journal does not touch this bank account", 404); if (entry.excluded) fail("A reversed journal (or its reversal) cannot match a bank line"); sum += entry.effectMinor; }
    if (sum !== line.amountMinor) fail("The chosen journals do not add up to the statement line");
    const stale = this.#staleLines(ownerId, statement);
    return this.#commit((owners) => {
      const current = this.#find(owners, ownerId, statementId); const target = current.lines.find((item) => item.id === lineId);
      if (target.match && !stale.has(target.id)) fail("This line is already matched; unmatch it first", 409);
      const used = this.#used(ownerState(owners, ownerId)); if (entryIds.some((id) => used.has(id))) fail("A chosen journal is already matched to another bank line", 409);
      target.match = { status: "matched", kind: "journal", entryId: entryIds[0], entryIds: [...entryIds], matchedAt: this.clock() };
      return target;
    });
  }

  async unmatch(ownerId, statementId, lineId) {
    assertOwner(ownerId);
    const stale = this.#staleLines(ownerId, this.#find(this.owners, ownerId, statementId));
    return this.#commit((owners) => {
      const line = this.#find(owners, ownerId, statementId).lines.find((item) => item.id === lineId); if (!line) fail("Statement line not found", 404);
      if (line.match?.kind === "adjustment" && !stale.has(line.id)) fail("This line was recorded as its own journal. Reverse that journal in Accounting first, then record it again.", 409);
      line.match = null; return line;
    });
  }

  // Bank-only items (fees, interest). Two phases so an interrupted post is retried with the
  // same idempotency key and can never post twice.
  async recordAdjustment(ownerId, statementId, lineId, { counterAccountId, description } = {}) {
    assertOwner(ownerId);
    const statement = this.#find(this.owners, ownerId, statementId);
    const line = statement.lines.find((item) => item.id === lineId); if (!line) fail("Statement line not found", 404);
    const stale = this.#staleLines(ownerId, statement);
    if (line.match?.status === "matched" && !stale.has(line.id)) fail("This line is already matched", 409);
    const counter = this.ledger.listAccounts(ownerId).find((account) => account.id === counterAccountId);
    if (!counter || counter.id === statement.bankAccountId) fail("Choose an active account other than the bank (for example Bank charges or Interest income)");
    // A retry after an interruption must send the identical journal, so it reuses the
    // pending key, account and wording - but only if that journal actually reached the
    // ledger. If it never did, the retry is a fresh request with the owner's new choices.
    const keyUsed = (key) => this.#bankEntries(ownerId, statement.bankAccountId).some((entry) => entry.idempotencyKey === key);
    const priorPending = line.match?.status === "pending_post" ? line.match : null;
    const pending = priorPending && keyUsed(priorPending.idempotencyKey) ? priorPending : null;
    // A line recorded again after its first journal was reversed needs a fresh key.
    const attempt = stale.has(line.id) || (priorPending && !pending) ? `:${randomUUID()}` : "";
    const idempotencyKey = pending?.idempotencyKey ?? `bank-adjustment:${statementId}:${lineId}${attempt}`;
    const counterId = pending?.counterAccountId ?? counter.id;
    const wording = pending?.description ?? (String(description ?? "").trim().slice(0, 200) || `Bank: ${line.description}`.slice(0, 200));
    await this.#commit((owners) => { const target = this.#find(owners, ownerId, statementId).lines.find((item) => item.id === lineId); target.match = { status: "pending_post", kind: "adjustment", idempotencyKey, counterAccountId: counterId, description: wording }; });
    const amount = Math.abs(line.amountMinor); const into = line.amountMinor > 0;
    let entry;
    try {
      entry = await this.ledger.post(ownerId, {
        accountingDate: line.date, description: wording,
        sourceReference: `bank-statement:${statementId}:${lineId}`, idempotencyKey,
        lines: [{ accountId: statement.bankAccountId, side: into ? "debit" : "credit", amountMinor: amount }, { accountId: counterId, side: into ? "credit" : "debit", amountMinor: amount }],
      });
    } catch (error) {
      // Refused by the ledger (locked period, inactive account): nothing was posted, so the
      // line goes back to unmatched instead of staying stuck as pending.
      if (!keyUsed(idempotencyKey)) await this.#commit((owners) => { const target = this.#find(owners, ownerId, statementId).lines.find((item) => item.id === lineId); target.match = null; });
      throw error;
    }
    return this.#commit((owners) => {
      const target = this.#find(owners, ownerId, statementId).lines.find((item) => item.id === lineId);
      target.match = { status: "matched", kind: "adjustment", entryId: entry.id, counterAccountId: counterId, idempotencyKey, matchedAt: this.clock() };
      return { line: target, entry };
    });
  }

  async complete(ownerId, statementId) {
    assertOwner(ownerId);
    const statement = this.#find(this.owners, ownerId, statementId);
    const stale = this.#staleLines(ownerId, statement);
    const open = statement.lines.filter((line) => line.match?.status !== "matched" || stale.has(line.id));
    if (open.length) fail(`${open.length} statement line${open.length === 1 ? " is" : "s are"} not matched yet`, 409);
    const entries = this.#bankEntries(ownerId, statement.bankAccountId, { through: statement.to }).filter((entry) => entry.accountingDate <= statement.to);
    const ledgerBalanceMinor = entries.reduce((sum, entry) => sum + entry.effectMinor, 0);
    return this.#commit((owners) => {
      const current = this.#find(owners, ownerId, statementId);
      const owner = ownerState(owners, ownerId); const used = this.#used(owner);
      // Uncleared items: unmatched book entries dated in this statement, plus entries an
      // earlier reconciliation of this account left outstanding that still have not cleared.
      // Anything older is already inside the bank's opening balance.
      const carried = new Set(owner.statements.filter((item) => item.bankAccountId === current.bankAccountId && item.status === "reconciled").flatMap((item) => item.receipt.outstandingEntryIds));
      const outstanding = entries.filter((entry) => !entry.excluded && !used.has(entry.id) && (entry.accountingDate >= current.from || carried.has(entry.id)));
      const outstandingMinor = outstanding.reduce((sum, entry) => sum + entry.effectMinor, 0);
      const body = {
        statementId, statementDigest: current.statementDigest, bankAccountId: current.bankAccountId, through: current.to,
        closingBalanceMinor: current.closingBalanceMinor, ledgerBalanceMinor, outstandingMinor,
        // Books minus uncleared items should equal the bank. Non-zero usually means an
        // opening balance or older activity is missing from the books.
        differenceMinor: ledgerBalanceMinor - outstandingMinor - current.closingBalanceMinor,
        outstandingEntryIds: outstanding.map((entry) => entry.id),
        matches: current.lines.map((line) => [line.id, line.match.entryIds ?? line.match.entryId]),
        completedAt: this.clock(),
      };
      current.receipt = { ...body, receiptDigest: sha256(body) };
      current.status = "reconciled";
      return current;
    });
  }

  exportData(ownerId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.statements ?? []); }
}
