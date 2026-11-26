import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

const SCHEMA_VERSION = 1;
const clone = (value) => structuredClone(value);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const text = (value, label, max = 200) => { if (typeof value !== "string" || !value.trim() || value.trim().length > max) fail(`${label} is required and must be at most ${max} characters`); return value.trim(); };
const date = (value, label) => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) fail(`${label} must use a valid YYYY-MM-DD date`); return value; };
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ownerState = (owners, ownerId) => owners.find((owner) => owner.ownerId === ownerId) ?? null;
const snapshot = (value, fields, required = []) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("Quote snapshot is incomplete");
  const result = {};
  for (const field of fields) {
    const entry = value[field] ?? ""; if (typeof entry !== "string" || entry.trim().length > 500 || (required.includes(field) && !entry.trim())) fail("Quote snapshot is incomplete"); result[field] = entry.trim();
  }
  return result;
};

function assertOwner(ownerId) {
  if (typeof ownerId !== "string" || !ownerId || ownerId.length > 200) fail("A valid receivables owner is required");
}

function validateQuote(ownerId, quote, currency) {
  if (!quote || quote.tenantId !== ownerId || quote.kind !== "quotes" || quote.status !== "accepted" || !/^[a-f0-9]{64}$/.test(quote.approvedHash ?? "") || quote.currency !== currency || !Number.isSafeInteger(quote.totalMinor) || quote.totalMinor <= 0 || !Array.isArray(quote.lines) || !quote.lines.length || quote.lines.length > 100) fail("Choose an accepted quote in the ledger currency");
  let total = 0; const lines = quote.lines.map((line) => {
    if (!line || typeof line.description !== "string" || !line.description.trim() || line.description.trim().length > 200 || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || !Number.isSafeInteger(line.unitMinor) || line.unitMinor < 0 || !Number.isSafeInteger(line.amountMinor) || line.amountMinor !== line.unitMinor * line.quantity || typeof line.unitPrice !== "string" || line.unitPrice.length > 20) fail("Quote snapshot contains invalid lines");
    total += line.amountMinor; if (!Number.isSafeInteger(total)) fail("Quote amount is too large");
    return { description: line.description.trim(), quantity: line.quantity, unitPrice: line.unitPrice, unitMinor: line.unitMinor, amountMinor: line.amountMinor };
  });
  if (total !== quote.totalMinor) fail("Quote total does not match its lines");
  return { id: text(quote.id, "Quote ID"), title: text(quote.title, "Quote title"), tenantId: ownerId, approvedHash: quote.approvedHash, currency, totalMinor: total, lines, contactSnapshot: snapshot(quote.contactSnapshot, ["name", "company", "email", "phone"], ["name"]), sellerSnapshot: snapshot(quote.sellerSnapshot, ["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"]) };
}

function validateState(state) {
  if (!state || state.schemaVersion !== SCHEMA_VERSION || !Array.isArray(state.owners)) fail("Invalid receivables state");
  const owners = new Set();
  for (const owner of state.owners) {
    assertOwner(owner?.ownerId);
    if (owners.has(owner.ownerId) || typeof owner.currency !== "string" || !owner.currency || !owner.settings || typeof owner.settings !== "object" || !owner.settings.receivableAccountId || !owner.settings.revenueAccountId || !owner.settings.settlementAccountId || !owner.counters || typeof owner.counters !== "object" || Array.isArray(owner.counters) || Object.entries(owner.counters).some(([year, counter]) => !/^\d{4}$/.test(year) || !Number.isSafeInteger(counter) || counter < 1 || counter > 999999) || !Array.isArray(owner.invoices)) fail("Invalid or duplicate receivables owner state");
    owners.add(owner.ownerId); const ids = new Set(); const numbers = new Set(); const quotes = new Set(); const keys = new Set();
    for (const invoice of owner.invoices) {
      const number = invoice?.number?.match(/^INV-(\d{4})-(\d{6})$/); let total = 0;
      if (Array.isArray(invoice?.lines)) for (const line of invoice.lines) total += Number.isSafeInteger(line?.amountMinor) ? line.amountMinor : Number.NaN;
      const expectedRequest = invoice ? digest({ sourceQuoteId: invoice.sourceQuoteId, approvedHash: invoice.sourceQuoteHash, issueDate: invoice.issueDate, dueDate: invoice.dueDate, idempotencyKey: invoice.idempotencyKey }) : null;
      if (!invoice?.id || ids.has(invoice.id) || numbers.has(invoice.number) || quotes.has(invoice.sourceQuoteId) || keys.has(invoice.idempotencyKey) || invoice.ownerId !== owner.ownerId || invoice.currency !== owner.currency || !number || number[1] !== invoice.issueDate?.slice(0, 4) || owner.counters[number[1]] < Number(number[2]) || invoice.dueDate < invoice.issueDate || !Array.isArray(invoice.lines) || !invoice.lines.length || total !== invoice.totalMinor || !invoice.posting || !invoice.posting.receivableAccountId || !invoice.posting.revenueAccountId || !["pending_post", "issued"].includes(invoice.status) || !Number.isSafeInteger(invoice.totalMinor) || invoice.totalMinor <= 0 || invoice.outstandingMinor !== invoice.totalMinor || invoice.requestDigest !== expectedRequest || (invoice.status === "issued") !== Boolean(invoice.ledgerJournalId)) fail("Invalid receivables invoice state");
      ids.add(invoice.id); numbers.add(invoice.number); quotes.add(invoice.sourceQuoteId); keys.add(invoice.idempotencyKey);
    }
  }
  return state;
}

export class ReceivablesStore {
  #pending = Promise.resolve();

  constructor({ stateFile, ledger, writeState = writeJsonAtomically, clock = () => new Date().toISOString() } = {}) {
    if (!ledger) throw new Error("Receivables requires a ledger");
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

  async configure(ownerId, input) {
    assertOwner(ownerId);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Receivables account mappings are required");
    const accounts = this.ledger.listAccounts(ownerId, { includeInactive: true }); const byId = new Map(accounts.map((account) => [account.id, account]));
    const receivable = byId.get(input.receivableAccountId); const revenue = byId.get(input.revenueAccountId); const settlement = byId.get(input.settlementAccountId);
    if (!receivable || receivable.type !== "asset") fail("Receivable account must be an owner asset account");
    if (!revenue || revenue.type !== "revenue") fail("Revenue account must be an owner revenue account");
    if (!settlement || settlement.type !== "asset") fail("Settlement account must be an owner asset account");
    if (![receivable, revenue, settlement].every((account) => account.isActive)) fail("Receivables account mappings must be active");
    const currency = this.ledger.trialBalance(ownerId).functionalCurrency; if (!currency) fail("Initialize accounting before receivables");
    return this.#commit((owners) => {
      let owner = ownerState(owners, ownerId); const now = this.clock();
      if (!owner) { owner = { ownerId, currency, settings: null, counters: {}, invoices: [], createdAt: now, updatedAt: now }; owners.push(owner); }
      if (owner.currency !== currency) fail("Receivables currency does not match the ledger");
      owner.settings = { receivableAccountId: receivable.id, revenueAccountId: revenue.id, settlementAccountId: settlement.id }; owner.updatedAt = now;
      return owner.settings;
    });
  }

  settings(ownerId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.settings ?? null); }

  async issueFromQuote(ownerId, quoteInput, input) {
    assertOwner(ownerId);
    const owner = ownerState(this.owners, ownerId); if (!owner?.settings) fail("Configure receivables before issuing invoices");
    const quote = validateQuote(ownerId, quoteInput, owner.currency);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Invoice details are required");
    const issueDate = date(input.issueDate, "Issue date"); const dueDate = date(input.dueDate, "Due date"); if (dueDate < issueDate) fail("Due date cannot be before issue date");
    const idempotencyKey = text(input.idempotencyKey, "Idempotency key");
    const requestDigest = digest({ sourceQuoteId: quote.id, approvedHash: quote.approvedHash, issueDate, dueDate, idempotencyKey });
    const staged = await this.#commit((owners) => {
      const current = ownerState(owners, ownerId); const byQuote = current.invoices.find((invoice) => invoice.sourceQuoteId === quote.id); if (byQuote) return byQuote;
      const byKey = current.invoices.find((invoice) => invoice.idempotencyKey === idempotencyKey); if (byKey) { if (byKey.requestDigest !== requestDigest) fail("Idempotency key already refers to another invoice", 409); return byKey; }
      const year = issueDate.slice(0, 4); const sequence = (current.counters[year] ?? 0) + 1; if (!Number.isSafeInteger(sequence) || sequence > 999999) fail("Invoice number sequence is exhausted"); current.counters[year] = sequence;
      const now = this.clock(); const invoice = { id: randomUUID(), ownerId, number: `INV-${year}-${String(sequence).padStart(6, "0")}`, sourceQuoteId: quote.id, sourceQuoteHash: quote.approvedHash, idempotencyKey, requestDigest, issueDate, dueDate, currency: owner.currency, title: quote.title, lines: quote.lines, totalMinor: quote.totalMinor, outstandingMinor: quote.totalMinor, customerSnapshot: quote.contactSnapshot, sellerSnapshot: quote.sellerSnapshot, posting: { receivableAccountId: current.settings.receivableAccountId, revenueAccountId: current.settings.revenueAccountId }, status: "pending_post", ledgerJournalId: null, createdAt: now, updatedAt: now };
      current.invoices.push(invoice); current.updatedAt = now; return invoice;
    });
    if (staged.status === "issued") return staged;
    return this.#postPending(ownerId, staged.id);
  }

  async #postPending(ownerId, invoiceId) {
    const owner = ownerState(this.owners, ownerId); const invoice = owner?.invoices.find((item) => item.id === invoiceId); if (!invoice) fail("Invoice not found", 404); if (invoice.status === "issued") return clone(invoice);
    const journal = await this.ledger.post(ownerId, { accountingDate: invoice.issueDate, description: `Invoice ${invoice.number}: ${invoice.title}`, sourceReference: `invoice:${invoice.id}`, idempotencyKey: `receivables:invoice:${invoice.id}`, lines: [{ accountId: invoice.posting.receivableAccountId, side: "debit", amountMinor: invoice.totalMinor }, { accountId: invoice.posting.revenueAccountId, side: "credit", amountMinor: invoice.totalMinor }] });
    return this.#commit((owners) => {
      const current = ownerState(owners, ownerId)?.invoices.find((item) => item.id === invoiceId); if (!current) fail("Invoice not found", 404);
      if (current.ledgerJournalId && current.ledgerJournalId !== journal.id) fail("Invoice ledger receipt changed", 409);
      current.ledgerJournalId = journal.id; current.status = "issued"; current.updatedAt = this.clock(); return current;
    });
  }

  async reconcilePending(ownerId) {
    assertOwner(ownerId); const pending = (ownerState(this.owners, ownerId)?.invoices ?? []).filter((invoice) => invoice.status === "pending_post"); let reconciled = 0; let failed = 0;
    for (const invoice of pending) { try { await this.#postPending(ownerId, invoice.id); reconciled++; } catch { failed++; } }
    return { reconciled, failed };
  }

  listInvoices(ownerId, { cursor = 0, limit = 100 } = {}) {
    assertOwner(ownerId); if (!Number.isSafeInteger(cursor) || cursor < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) fail("Invoice pagination is invalid");
    const invoices = ownerState(this.owners, ownerId)?.invoices ?? []; const data = invoices.slice(cursor, cursor + limit); return clone({ data, nextCursor: invoices.length > cursor + limit ? cursor + limit : null });
  }

  getInvoice(ownerId, invoiceId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.invoices.find((invoice) => invoice.id === invoiceId) ?? null); }
}
