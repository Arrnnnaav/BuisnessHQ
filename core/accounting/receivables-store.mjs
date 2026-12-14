import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";
import { validateIndianStateCode } from "./india-bill-calculator.mjs";

// GST on an invoice issued from a quote: the quote total (which excludes tax) is the taxable
// value; one rate applies to the invoice. Same state as the seller → CGST + SGST halves;
// another state → IGST. Rounded to the nearest minor unit, like Create Bill.
// A credit on a GST invoice reverses tax in the same proportion as the invoice carried it.
function creditLines(invoice, credit) {
  const parts = invoice.tax ? TAX_PARTS.filter(([part]) => invoice.tax[part]).map(([part, account]) => ({ accountId: invoice.tax.accounts[account], amountMinor: Math.floor((credit.amountMinor * invoice.tax[part] + Math.floor(invoice.totalMinor / 2)) / invoice.totalMinor) })).filter((line) => line.amountMinor > 0) : [];
  const revenueMinor = credit.amountMinor - parts.reduce((sum, line) => sum + line.amountMinor, 0);
  return [{ accountId: credit.posting.revenueAccountId, side: "debit", amountMinor: revenueMinor }, ...parts.map((line) => ({ ...line, side: "debit" })), { accountId: credit.posting.receivableAccountId, side: "credit", amountMinor: credit.amountMinor }];
}
function invoiceTax(taxableMinor, input, setup) {
  if (input.gstRateBasisPoints == null || input.gstRateBasisPoints === 0) return null;
  if (!setup?.supplierStateCode || !setup.cgstAccountId || !setup.sgstAccountId || !setup.igstAccountId) fail("Set up Create Bill (your state and GST accounts) before adding GST to an invoice");
  const rateBasisPoints = input.gstRateBasisPoints; if (!Number.isSafeInteger(rateBasisPoints) || rateBasisPoints < 0 || rateBasisPoints > 10000) fail("GST rate is invalid");
  const placeOfSupplyStateCode = input.placeOfSupplyStateCode || setup.supplierStateCode; if (!validateIndianStateCode(placeOfSupplyStateCode)) fail("Customer state code is invalid");
  const taxMinor = Math.floor((taxableMinor * rateBasisPoints + 5000) / 10000); if (!Number.isSafeInteger(taxMinor)) fail("Invoice tax is out of range");
  const interstate = placeOfSupplyStateCode !== setup.supplierStateCode; const cgstMinor = interstate ? 0 : Math.floor(taxMinor / 2);
  const hsnSac = String(input.hsnSac ?? "").trim(); if (hsnSac && !/^\d{4,8}$/.test(hsnSac)) fail("HSN/SAC code must be 4 to 8 digits");
  return { rateBasisPoints, hsnSac, placeOfSupplyStateCode, supplierStateCode: setup.supplierStateCode, supplierGstin: setup.supplierGstin ?? "", taxableMinor, cgstMinor, sgstMinor: interstate ? 0 : taxMinor - cgstMinor, igstMinor: interstate ? taxMinor : 0, taxMinor, accounts: { cgstAccountId: setup.cgstAccountId, sgstAccountId: setup.sgstAccountId, igstAccountId: setup.igstAccountId } };
}
const TAX_PARTS = [["cgstMinor", "cgstAccountId"], ["sgstMinor", "sgstAccountId"], ["igstMinor", "igstAccountId"]];

const SCHEMA_VERSION = 1;
const clone = (value) => structuredClone(value);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const text = (value, label, max = 200) => { if (typeof value !== "string" || !value.trim() || value.trim().length > max) fail(`${label} is required and must be at most ${max} characters`); return value.trim(); };
const date = (value, label) => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) fail(`${label} must use a valid YYYY-MM-DD date`); return value; };
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ownerState = (owners, ownerId) => owners.find((owner) => owner.ownerId === ownerId) ?? null;
const PAYMENT_METHODS = new Set(["cash", "bank", "external"]);
const optionalText = (value, label, max = 200) => value == null || value === "" ? "" : text(value, label, max);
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

function refreshInvoice(owner, invoice) {
  const paid = owner.payments.filter((item) => item.invoiceId === invoice.id && item.status === "posted" && item.reversal?.status !== "posted").reduce((sum, item) => sum + item.amountMinor, 0);
  const credited = owner.credits.filter((item) => item.invoiceId === invoice.id && item.status === "posted" && item.reversal?.status !== "posted").reduce((sum, item) => sum + item.amountMinor, 0);
  invoice.outstandingMinor = invoice.totalMinor - paid - credited;
  if (invoice.outstandingMinor === 0) invoice.status = credited === invoice.totalMinor ? "voided_by_full_credit" : "paid";
  else if (paid > 0) invoice.status = "partially_paid";
  else if (credited > 0) invoice.status = "credited";
  else invoice.status = invoice.ledgerJournalId ? "issued" : "pending_post";
  return invoice;
}

function reservedOutstanding(owner, invoice) {
  const pending = [...owner.payments, ...owner.credits].filter((item) => item.invoiceId === invoice.id && item.status === "pending_post").reduce((sum, item) => sum + item.amountMinor, 0);
  return invoice.outstandingMinor - pending;
}

function validateState(state) {
  if (!state || state.schemaVersion !== SCHEMA_VERSION || !Array.isArray(state.owners)) fail("Invalid receivables state");
  const owners = new Set();
  for (const owner of state.owners) {
    assertOwner(owner?.ownerId);
    if (owners.has(owner.ownerId) || typeof owner.currency !== "string" || !owner.currency || !owner.settings || typeof owner.settings !== "object" || !owner.settings.receivableAccountId || !owner.settings.revenueAccountId || !owner.settings.settlementAccountId || !owner.counters || typeof owner.counters !== "object" || Array.isArray(owner.counters) || Object.entries(owner.counters).some(([year, counter]) => !/^\d{4}$/.test(year) || !Number.isSafeInteger(counter) || counter < 1 || counter > 999999) || !owner.creditCounters || typeof owner.creditCounters !== "object" || Array.isArray(owner.creditCounters) || Object.entries(owner.creditCounters).some(([year, counter]) => !/^\d{4}$/.test(year) || !Number.isSafeInteger(counter) || counter < 1 || counter > 999999) || !Array.isArray(owner.invoices) || !Array.isArray(owner.payments) || !Array.isArray(owner.credits)) fail("Invalid or duplicate receivables owner state");
    owners.add(owner.ownerId); const ids = new Set(); const numbers = new Set(); const quotes = new Set(); const keys = new Set();
    for (const invoice of owner.invoices) {
      const number = invoice?.number?.match(/^INV-(\d{4})-(\d{6})$/); let total = 0;
      date(invoice?.issueDate, "Invoice issue date"); date(invoice?.dueDate, "Invoice due date");
      if (Array.isArray(invoice?.lines)) for (const line of invoice.lines) total += Number.isSafeInteger(line?.amountMinor) ? line.amountMinor : Number.NaN;
      const expectedRequest = invoice ? digest({ sourceQuoteId: invoice.sourceQuoteId, approvedHash: invoice.sourceQuoteHash, issueDate: invoice.issueDate, dueDate: invoice.dueDate, idempotencyKey: invoice.idempotencyKey }) : null;
      if (!invoice?.id || ids.has(invoice.id) || numbers.has(invoice.number) || quotes.has(invoice.sourceQuoteId) || keys.has(invoice.idempotencyKey) || invoice.ownerId !== owner.ownerId || invoice.currency !== owner.currency || !number || number[1] !== invoice.issueDate?.slice(0, 4) || owner.counters[number[1]] < Number(number[2]) || invoice.dueDate < invoice.issueDate || !Array.isArray(invoice.lines) || !invoice.lines.length || total !== invoice.totalMinor || !invoice.posting || !invoice.posting.receivableAccountId || !invoice.posting.revenueAccountId || !["pending_post", "issued", "partially_paid", "paid", "credited", "voided_by_full_credit"].includes(invoice.status) || !Number.isSafeInteger(invoice.totalMinor) || invoice.totalMinor <= 0 || !Number.isSafeInteger(invoice.outstandingMinor) || invoice.outstandingMinor < 0 || invoice.outstandingMinor > invoice.totalMinor || invoice.requestDigest !== expectedRequest || (invoice.status !== "pending_post") !== Boolean(invoice.ledgerJournalId)) fail("Invalid receivables invoice state");
      ids.add(invoice.id); numbers.add(invoice.number); quotes.add(invoice.sourceQuoteId); keys.add(invoice.idempotencyKey);
    }
    const financialIds = new Set(); const financialKeys = new Set(keys); const creditNumbers = new Set();
    const settlements = [...owner.payments.map((record) => ({ record, isCredit: false })), ...owner.credits.map((record) => ({ record, isCredit: true }))];
    for (const { record, isCredit } of settlements) {
      date(record?.accountingDate, isCredit ? "Credit date" : "Payment date");
      const invoice = owner.invoices.find((item) => item.id === record?.invoiceId);
      const expectedDigest = isCredit ? digest({ invoiceId: record.invoiceId, accountingDate: record.accountingDate, amountMinor: record.amountMinor, reason: record.reason, idempotencyKey: record.idempotencyKey }) : digest({ invoiceId: record.invoiceId, accountingDate: record.accountingDate, amountMinor: record.amountMinor, method: record.method, externalReference: record.externalReference, idempotencyKey: record.idempotencyKey });
      const creditNumber = isCredit ? record.number?.match(/^CN-(\d{4})-(\d{6})$/) : null;
      const invalidCredit = isCredit && (!record.posting?.revenueAccountId || !creditNumber || creditNumbers.has(record.number) || creditNumber[1] !== record.accountingDate.slice(0, 4) || owner.creditCounters[creditNumber[1]] < Number(creditNumber[2]) || typeof record.reason !== "string" || !record.reason || record.reason.length > 500);
      const invalidPayment = !isCredit && (!record.posting?.settlementAccountId || !PAYMENT_METHODS.has(record.method) || typeof record.externalReference !== "string" || record.externalReference.length > 200 || (record.method !== "cash" && !record.externalReference));
      const reversal = record.reversal; const expectedReversalDigest = reversal ? digest({ accountingDate: reversal.accountingDate, reason: reversal.reason, idempotencyKey: reversal.idempotencyKey }) : null;
      const invalidReversal = reversal != null && (typeof reversal !== "object" || Array.isArray(reversal) || date(reversal.accountingDate, "Reversal date") < record.accountingDate || typeof reversal.reason !== "string" || !reversal.reason || reversal.reason.length > 500 || typeof reversal.idempotencyKey !== "string" || !reversal.idempotencyKey || reversal.idempotencyKey.length > 200 || financialKeys.has(reversal.idempotencyKey) || reversal.requestDigest !== expectedReversalDigest || !["pending_post", "posted"].includes(reversal.status) || (reversal.status === "posted") !== Boolean(reversal.ledgerJournalId));
      if (!record?.id || financialIds.has(record.id) || financialKeys.has(record.idempotencyKey) || !invoice || record.ownerId !== owner.ownerId || record.accountingDate < invoice.issueDate || !["pending_post", "posted"].includes(record.status) || !Number.isSafeInteger(record.amountMinor) || record.amountMinor <= 0 || record.requestDigest !== expectedDigest || (record.status === "posted") !== Boolean(record.ledgerJournalId) || !record.posting?.receivableAccountId || invalidCredit || invalidPayment || invalidReversal) fail("Invalid receivables settlement state");
      financialIds.add(record.id); financialKeys.add(record.idempotencyKey);
      if (reversal) financialKeys.add(reversal.idempotencyKey);
      if (isCredit) creditNumbers.add(record.number);
    }
    for (const invoice of owner.invoices) { const copy = clone(invoice); refreshInvoice(owner, copy); if (copy.status !== invoice.status || copy.outstandingMinor !== invoice.outstandingMinor) fail("Invalid receivables invoice balance state"); }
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
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      for (const owner of state?.owners ?? []) { owner.creditCounters ??= {}; owner.payments ??= []; owner.credits ??= []; }
      this.owners = clone(validateState(state).owners);
    }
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
      if (!owner) { owner = { ownerId, currency, settings: null, counters: {}, creditCounters: {}, invoices: [], payments: [], credits: [], createdAt: now, updatedAt: now }; owners.push(owner); }
      if (owner.currency !== currency) fail("Receivables currency does not match the ledger");
      owner.settings = { receivableAccountId: receivable.id, revenueAccountId: revenue.id, settlementAccountId: settlement.id }; owner.updatedAt = now;
      return owner.settings;
    });
  }

  settings(ownerId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.settings ?? null); }

  async issueFromQuote(ownerId, quoteInput, input, taxSetup = null) {
    assertOwner(ownerId);
    const owner = ownerState(this.owners, ownerId); if (!owner?.settings) fail("Configure receivables before issuing invoices");
    const quote = validateQuote(ownerId, quoteInput, owner.currency);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Invoice details are required");
    const issueDate = date(input.issueDate, "Issue date"); const dueDate = date(input.dueDate, "Due date"); if (dueDate < issueDate) fail("Due date cannot be before issue date");
    const idempotencyKey = text(input.idempotencyKey, "Idempotency key");
    const tax = invoiceTax(quote.totalMinor, input, taxSetup); const totalMinor = quote.totalMinor + (tax?.taxMinor ?? 0); if (!Number.isSafeInteger(totalMinor)) fail("Invoice total is out of range");
    this.ledger.assertPostingAllowed(ownerId, { accountingDate: issueDate, accountIds: [owner.settings.receivableAccountId, owner.settings.revenueAccountId, ...(tax ? TAX_PARTS.filter(([part]) => tax[part]).map(([, account]) => tax.accounts[account]) : [])] });
    const requestDigest = digest({ sourceQuoteId: quote.id, approvedHash: quote.approvedHash, issueDate, dueDate, idempotencyKey, ...(tax ? { gstRateBasisPoints: tax.rateBasisPoints, placeOfSupplyStateCode: tax.placeOfSupplyStateCode, hsnSac: tax.hsnSac } : {}) });
    const staged = await this.#commit((owners) => {
      const current = ownerState(owners, ownerId); const byQuote = current.invoices.find((invoice) => invoice.sourceQuoteId === quote.id); if (byQuote) return byQuote;
      const byKey = current.invoices.find((invoice) => invoice.idempotencyKey === idempotencyKey); if (byKey) { if (byKey.requestDigest !== requestDigest) fail("Idempotency key already refers to another invoice", 409); return byKey; }
      const year = issueDate.slice(0, 4); const sequence = (current.counters[year] ?? 0) + 1; if (!Number.isSafeInteger(sequence) || sequence > 999999) fail("Invoice number sequence is exhausted"); current.counters[year] = sequence;
      const now = this.clock(); const invoice = { id: randomUUID(), ownerId, number: `INV-${year}-${String(sequence).padStart(6, "0")}`, sourceQuoteId: quote.id, sourceQuoteHash: quote.approvedHash, idempotencyKey, requestDigest, issueDate, dueDate, currency: owner.currency, title: quote.title, lines: quote.lines, ...(tax ? { tax } : {}), totalMinor, outstandingMinor: totalMinor, customerSnapshot: quote.contactSnapshot, sellerSnapshot: quote.sellerSnapshot, posting: { receivableAccountId: current.settings.receivableAccountId, revenueAccountId: current.settings.revenueAccountId }, status: "pending_post", ledgerJournalId: null, createdAt: now, updatedAt: now };
      current.invoices.push(invoice); current.updatedAt = now; return invoice;
    });
    if (staged.status === "issued") return staged;
    return this.#postPending(ownerId, staged.id);
  }

  async #postPending(ownerId, invoiceId) {
    const owner = ownerState(this.owners, ownerId); const invoice = owner?.invoices.find((item) => item.id === invoiceId); if (!invoice) fail("Invoice not found", 404); if (invoice.status === "issued") return clone(invoice);
    const journal = await this.ledger.post(ownerId, { accountingDate: invoice.issueDate, description: `Invoice ${invoice.number}: ${invoice.title}`, sourceReference: `invoice:${invoice.id}`, idempotencyKey: `receivables:invoice:${invoice.id}`, lines: [{ accountId: invoice.posting.receivableAccountId, side: "debit", amountMinor: invoice.totalMinor }, { accountId: invoice.posting.revenueAccountId, side: "credit", amountMinor: invoice.tax?.taxableMinor ?? invoice.totalMinor }, ...(invoice.tax ? TAX_PARTS.filter(([part]) => invoice.tax[part]).map(([part, account]) => ({ accountId: invoice.tax.accounts[account], side: "credit", amountMinor: invoice.tax[part] })) : [])] });
    return this.#commit((owners) => {
      const current = ownerState(owners, ownerId)?.invoices.find((item) => item.id === invoiceId); if (!current) fail("Invoice not found", 404);
      if (current.ledgerJournalId && current.ledgerJournalId !== journal.id) fail("Invoice ledger receipt changed", 409);
      current.ledgerJournalId = journal.id; current.status = "issued"; current.updatedAt = this.clock(); return current;
    });
  }

  async recordPayment(ownerId, invoiceId, input) {
    assertOwner(ownerId);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Payment details are required");
    const accountingDate = date(input.accountingDate, "Payment date"); const amountMinor = input.amountMinor; const method = input.method; const externalReference = optionalText(input.externalReference, "Payment reference"); const idempotencyKey = text(input.idempotencyKey, "Idempotency key");
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) fail("Payment amount must be positive whole minor units");
    if (!PAYMENT_METHODS.has(method) || (method !== "cash" && !externalReference)) fail("Choose a payment method and reference");
    const currentInvoice = ownerState(this.owners, ownerId)?.invoices.find((item) => item.id === invoiceId);
    if (currentInvoice) this.ledger.assertPostingAllowed(ownerId, { accountingDate, accountIds: [ownerState(this.owners, ownerId).settings.settlementAccountId, currentInvoice.posting.receivableAccountId] });
    const requestDigest = digest({ invoiceId, accountingDate, amountMinor, method, externalReference, idempotencyKey });
    const staged = await this.#commit((owners) => {
      const owner = ownerState(owners, ownerId); const invoice = owner?.invoices.find((item) => item.id === invoiceId);
      if (!invoice) fail("Invoice not found", 404); if (!invoice.ledgerJournalId) fail("Invoice posting is not complete", 409); if (accountingDate < invoice.issueDate) fail("Payment cannot be dated before the invoice");
      const existing = owner.payments.find((item) => item.idempotencyKey === idempotencyKey);
      if (existing) { if (existing.requestDigest !== requestDigest) fail("Idempotency key already refers to another payment", 409); return existing; }
      if (owner.credits.some((item) => item.idempotencyKey === idempotencyKey)) fail("Idempotency key already refers to another receivable action", 409);
      if (amountMinor > reservedOutstanding(owner, invoice)) fail("Payment exceeds the invoice outstanding amount", 409);
      const now = this.clock(); const payment = { id: randomUUID(), ownerId, invoiceId, accountingDate, amountMinor, method, externalReference, idempotencyKey, requestDigest, posting: { settlementAccountId: owner.settings.settlementAccountId, receivableAccountId: invoice.posting.receivableAccountId }, status: "pending_post", ledgerJournalId: null, createdAt: now, updatedAt: now };
      owner.payments.push(payment); owner.updatedAt = now; return payment;
    });
    return staged.status === "posted" ? staged : this.#postPayment(ownerId, staged.id);
  }

  async #postPayment(ownerId, paymentId) {
    const owner = ownerState(this.owners, ownerId); const payment = owner?.payments.find((item) => item.id === paymentId); const invoice = owner?.invoices.find((item) => item.id === payment?.invoiceId);
    if (!payment || !invoice) fail("Payment not found", 404); if (payment.status === "posted") return clone(payment);
    const journal = await this.ledger.post(ownerId, { accountingDate: payment.accountingDate, description: `Payment for ${invoice.number}`, sourceReference: `payment:${payment.id}`, idempotencyKey: `receivables:payment:${payment.id}`, lines: [{ accountId: payment.posting.settlementAccountId, side: "debit", amountMinor: payment.amountMinor }, { accountId: payment.posting.receivableAccountId, side: "credit", amountMinor: payment.amountMinor }] });
    return this.#commit((owners) => {
      const currentOwner = ownerState(owners, ownerId); const current = currentOwner?.payments.find((item) => item.id === paymentId); const currentInvoice = currentOwner?.invoices.find((item) => item.id === current?.invoiceId);
      if (!current || !currentInvoice) fail("Payment not found", 404); if (current.ledgerJournalId && current.ledgerJournalId !== journal.id) fail("Payment ledger receipt changed", 409);
      current.ledgerJournalId = journal.id; current.status = "posted"; current.updatedAt = this.clock(); refreshInvoice(currentOwner, currentInvoice); currentInvoice.updatedAt = current.updatedAt; return current;
    });
  }

  async issueCredit(ownerId, invoiceId, input) {
    assertOwner(ownerId);
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Credit note details are required");
    const accountingDate = date(input.accountingDate, "Credit date"); const amountMinor = input.amountMinor; const reason = text(input.reason, "Credit reason", 500); const idempotencyKey = text(input.idempotencyKey, "Idempotency key");
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) fail("Credit amount must be positive whole minor units");
    const currentInvoice = ownerState(this.owners, ownerId)?.invoices.find((item) => item.id === invoiceId);
    if (currentInvoice) this.ledger.assertPostingAllowed(ownerId, { accountingDate, accountIds: [currentInvoice.posting.revenueAccountId, currentInvoice.posting.receivableAccountId] });
    const requestDigest = digest({ invoiceId, accountingDate, amountMinor, reason, idempotencyKey });
    const staged = await this.#commit((owners) => {
      const owner = ownerState(owners, ownerId); const invoice = owner?.invoices.find((item) => item.id === invoiceId);
      if (!invoice) fail("Invoice not found", 404); if (!invoice.ledgerJournalId) fail("Invoice posting is not complete", 409); if (accountingDate < invoice.issueDate) fail("Credit cannot be dated before the invoice");
      const existing = owner.credits.find((item) => item.idempotencyKey === idempotencyKey);
      if (existing) { if (existing.requestDigest !== requestDigest) fail("Idempotency key already refers to another credit note", 409); return existing; }
      if (owner.payments.some((item) => item.idempotencyKey === idempotencyKey)) fail("Idempotency key already refers to another receivable action", 409);
      if (amountMinor > reservedOutstanding(owner, invoice)) fail("Credit exceeds the invoice outstanding amount", 409);
      const year = accountingDate.slice(0, 4); const sequence = (owner.creditCounters[year] ?? 0) + 1; if (!Number.isSafeInteger(sequence) || sequence > 999999) fail("Credit note number sequence is exhausted"); owner.creditCounters[year] = sequence;
      const now = this.clock(); const credit = { id: randomUUID(), ownerId, invoiceId, number: `CN-${year}-${String(sequence).padStart(6, "0")}`, accountingDate, amountMinor, reason, idempotencyKey, requestDigest, posting: { revenueAccountId: invoice.posting.revenueAccountId, receivableAccountId: invoice.posting.receivableAccountId }, status: "pending_post", ledgerJournalId: null, createdAt: now, updatedAt: now };
      owner.credits.push(credit); owner.updatedAt = now; return credit;
    });
    return staged.status === "posted" ? staged : this.#postCredit(ownerId, staged.id);
  }

  async #postCredit(ownerId, creditId) {
    const owner = ownerState(this.owners, ownerId); const credit = owner?.credits.find((item) => item.id === creditId); const invoice = owner?.invoices.find((item) => item.id === credit?.invoiceId);
    if (!credit || !invoice) fail("Credit note not found", 404); if (credit.status === "posted") return clone(credit);
    const journal = await this.ledger.post(ownerId, { accountingDate: credit.accountingDate, description: `Credit ${credit.number}: ${credit.reason}`, sourceReference: `credit:${credit.id}`, idempotencyKey: `receivables:credit:${credit.id}`, lines: creditLines(invoice, credit) });
    return this.#commit((owners) => {
      const currentOwner = ownerState(owners, ownerId); const current = currentOwner?.credits.find((item) => item.id === creditId); const currentInvoice = currentOwner?.invoices.find((item) => item.id === current?.invoiceId);
      if (!current || !currentInvoice) fail("Credit note not found", 404); if (current.ledgerJournalId && current.ledgerJournalId !== journal.id) fail("Credit ledger receipt changed", 409);
      current.ledgerJournalId = journal.id; current.status = "posted"; current.updatedAt = this.clock(); refreshInvoice(currentOwner, currentInvoice); currentInvoice.updatedAt = current.updatedAt; return current;
    });
  }

  async reversePayment(ownerId, paymentId, input) { return this.#reverseSettlement(ownerId, "payments", paymentId, input); }

  async reverseCredit(ownerId, creditId, input) { return this.#reverseSettlement(ownerId, "credits", creditId, input); }

  async #reverseSettlement(ownerId, collection, recordId, input) {
    assertOwner(ownerId); if (!input || typeof input !== "object" || Array.isArray(input)) fail("Reversal details are required");
    const accountingDate = date(input.accountingDate, "Reversal date"); const reason = text(input.reason, "Reversal reason", 500); const idempotencyKey = text(input.idempotencyKey, "Idempotency key");
    const requestDigest = digest({ accountingDate, reason, idempotencyKey }); const label = collection === "payments" ? "Payment" : "Credit note";
    this.ledger.assertAccountingDateOpen(ownerId, accountingDate);
    const staged = await this.#commit((owners) => {
      const owner = ownerState(owners, ownerId); const record = owner?.[collection].find((item) => item.id === recordId);
      if (!record) fail(`${label} not found`, 404); if (record.status !== "posted") fail(`${label} posting is not complete`, 409); if (accountingDate < record.accountingDate) fail("Reversal cannot be dated before the original record");
      if (record.reversal) { if (record.reversal.requestDigest !== requestDigest) fail(`${label} is already being reversed`, 409); return record; }
      record.reversal = { accountingDate, reason, idempotencyKey, requestDigest, status: "pending_post", ledgerJournalId: null, createdAt: this.clock(), updatedAt: this.clock() }; return record;
    });
    return staged.reversal.status === "posted" ? staged : this.#postSettlementReversal(ownerId, collection, recordId);
  }

  async #postSettlementReversal(ownerId, collection, recordId) {
    const owner = ownerState(this.owners, ownerId); const record = owner?.[collection].find((item) => item.id === recordId); const label = collection === "payments" ? "Payment" : "Credit note";
    if (!record?.reversal) fail(`${label} reversal not found`, 404); if (record.reversal.status === "posted") return clone(record);
    const journal = await this.ledger.reverse(ownerId, record.ledgerJournalId, { accountingDate: record.reversal.accountingDate, reason: record.reversal.reason, idempotencyKey: `receivables:${collection}:${record.id}:reversal` });
    return this.#commit((owners) => {
      const currentOwner = ownerState(owners, ownerId); const current = currentOwner?.[collection].find((item) => item.id === recordId); const invoice = currentOwner?.invoices.find((item) => item.id === current?.invoiceId);
      if (!current?.reversal || !invoice) fail(`${label} reversal not found`, 404); if (current.reversal.ledgerJournalId && current.reversal.ledgerJournalId !== journal.id) fail(`${label} reversal ledger receipt changed`, 409);
      current.reversal.ledgerJournalId = journal.id; current.reversal.status = "posted"; current.reversal.updatedAt = this.clock(); refreshInvoice(currentOwner, invoice); invoice.updatedAt = current.reversal.updatedAt; return current;
    });
  }

  async reconcilePending(ownerId) {
    assertOwner(ownerId); const owner = ownerState(this.owners, ownerId); const pending = [
      ...(owner?.invoices ?? []).filter((item) => item.status === "pending_post").map((item) => () => this.#postPending(ownerId, item.id)),
      ...(owner?.payments ?? []).filter((item) => item.status === "pending_post").map((item) => () => this.#postPayment(ownerId, item.id)),
      ...(owner?.credits ?? []).filter((item) => item.status === "pending_post").map((item) => () => this.#postCredit(ownerId, item.id)),
      ...(owner?.payments ?? []).filter((item) => item.reversal?.status === "pending_post").map((item) => () => this.#postSettlementReversal(ownerId, "payments", item.id)),
      ...(owner?.credits ?? []).filter((item) => item.reversal?.status === "pending_post").map((item) => () => this.#postSettlementReversal(ownerId, "credits", item.id)),
    ]; let reconciled = 0; let failed = 0;
    for (const post of pending) { try { await post(); reconciled++; } catch { failed++; } }
    return { reconciled, failed };
  }

  aging(ownerId, { asOf } = {}) {
    assertOwner(ownerId); const through = date(asOf, "Aging date"); const buckets = { current: { count: 0, totalMinor: 0 }, days1To30: { count: 0, totalMinor: 0 }, days31To60: { count: 0, totalMinor: 0 }, days61To90: { count: 0, totalMinor: 0 }, days91Plus: { count: 0, totalMinor: 0 } };
    for (const invoice of ownerState(this.owners, ownerId)?.invoices ?? []) {
      if (!invoice.ledgerJournalId || invoice.outstandingMinor <= 0) continue;
      const days = Math.floor((Date.parse(`${through}T00:00:00Z`) - Date.parse(`${invoice.dueDate}T00:00:00Z`)) / 86400000);
      const key = days <= 0 ? "current" : days <= 30 ? "days1To30" : days <= 60 ? "days31To60" : days <= 90 ? "days61To90" : "days91Plus";
      buckets[key].count++; buckets[key].totalMinor += invoice.outstandingMinor;
    }
    const totalOutstandingMinor = Object.values(buckets).reduce((sum, bucket) => sum + bucket.totalMinor, 0); return clone({ asOf: through, currency: ownerState(this.owners, ownerId)?.currency ?? null, buckets, totalOutstandingMinor });
  }

  overdueInvoices(ownerId, { asOf, limit = 500 } = {}) {
    assertOwner(ownerId); const through = date(asOf, "Overdue date");
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) fail("Overdue invoice limit is invalid");
    return clone((ownerState(this.owners, ownerId)?.invoices ?? []).filter((invoice) => invoice.ledgerJournalId && invoice.outstandingMinor > 0 && invoice.dueDate < through).sort((left, right) => left.dueDate.localeCompare(right.dueDate) || left.number.localeCompare(right.number)).slice(0, limit));
  }

  listInvoices(ownerId, { cursor = 0, limit = 100 } = {}) {
    assertOwner(ownerId); if (!Number.isSafeInteger(cursor) || cursor < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) fail("Invoice pagination is invalid");
    const invoices = ownerState(this.owners, ownerId)?.invoices ?? []; const data = invoices.slice(cursor, cursor + limit); return clone({ data, nextCursor: invoices.length > cursor + limit ? cursor + limit : null });
  }

  getInvoice(ownerId, invoiceId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.invoices.find((invoice) => invoice.id === invoiceId) ?? null); }

  invoiceDetail(ownerId, invoiceId) {
    assertOwner(ownerId);
    const owner = ownerState(this.owners, ownerId); const invoice = owner?.invoices.find((item) => item.id === invoiceId);
    if (!invoice) return null;
    return clone({ invoice, payments: owner.payments.filter((item) => item.invoiceId === invoiceId), credits: owner.credits.filter((item) => item.invoiceId === invoiceId) });
  }

  exportData(ownerId) {
    assertOwner(ownerId);
    const owner = ownerState(this.owners, ownerId);
    return clone(owner ? { currency: owner.currency, settings: owner.settings, invoices: owner.invoices, payments: owner.payments, credits: owner.credits } : { currency: null, settings: null, invoices: [], payments: [], credits: [] });
  }
}
