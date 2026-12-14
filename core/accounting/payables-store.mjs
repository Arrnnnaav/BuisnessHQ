import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

const SCHEMA_VERSION = 1;
const PAYMENT_METHODS = new Set(["cash", "bank", "external"]);
const clone = (value) => structuredClone(value);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ownerState = (owners, ownerId) => owners.find((owner) => owner.ownerId === ownerId) ?? null;
const requiredText = (value, label, max = 200) => { if (typeof value !== "string" || !value.trim() || value.trim().length > max) fail(`${label} is required and must be at most ${max} characters`); return value.trim(); };
const optionalText = (value, label, max = 200) => value == null || value === "" ? "" : requiredText(value, label, max);
const validDate = (value, label) => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) fail(`${label} must use a valid YYYY-MM-DD date`); return value; };
const assertOwner = (ownerId) => { if (typeof ownerId !== "string" || !ownerId || ownerId.length > 200) fail("A valid payables owner is required"); };

function supplierInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("Supplier details are required");
  const gstin = optionalText(input.gstin, "GSTIN", 15).toUpperCase();
  if (gstin && !/^\d{2}[A-Z0-9]{13}$/.test(gstin)) fail("GSTIN must be a 15-character Indian GST number");
  const paymentTermsDays = input.paymentTermsDays ?? 0;
  if (!Number.isSafeInteger(paymentTermsDays) || paymentTermsDays < 0 || paymentTermsDays > 3650) fail("Payment terms must be from 0 to 3650 days");
  return { name: requiredText(input.name, "Supplier name"), gstin, email: optionalText(input.email, "Supplier email", 320), phone: optionalText(input.phone, "Supplier phone", 40), address: optionalText(input.address, "Supplier address", 1000), paymentTermsDays };
}

function billLines(input) {
  if (!Array.isArray(input) || !input.length || input.length > 100) fail("A bill needs from 1 to 100 lines");
  let totalMinor = 0;
  const lines = input.map((line) => {
    if (!line || typeof line !== "object" || Array.isArray(line)) fail("Bill line is invalid");
    const amountMinor = line.amountMinor;
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) fail("Bill line amount must be a positive integer in minor units");
    totalMinor += amountMinor; if (!Number.isSafeInteger(totalMinor)) fail("Bill total is too large");
    return { description: requiredText(line.description, "Bill line description"), amountMinor };
  });
  return { lines, totalMinor };
}

function refreshBill(owner, bill) {
  if (bill.reversal?.status === "posted") { bill.status = "reversed"; bill.outstandingMinor = 0; return bill; }
  const paidMinor = owner.payments.filter((payment) => payment.billId === bill.id && payment.status === "posted" && payment.reversal?.status !== "posted").reduce((sum, payment) => sum + payment.amountMinor, 0);
  bill.outstandingMinor = bill.totalMinor - paidMinor;
  if (!bill.ledgerJournalId) bill.status = "pending_post";
  else if (bill.outstandingMinor === 0) bill.status = "paid";
  else if (paidMinor > 0) bill.status = "partially_paid";
  else bill.status = "unpaid";
  return bill;
}

function reservedOutstanding(owner, bill) {
  const pendingMinor = owner.payments.filter((payment) => payment.billId === bill.id && payment.status === "pending_post").reduce((sum, payment) => sum + payment.amountMinor, 0);
  return bill.outstandingMinor - pendingMinor;
}

function validateState(state) {
  if (!state || state.schemaVersion !== SCHEMA_VERSION || !Array.isArray(state.owners)) fail("Invalid payables state");
  const ownerIds = new Set();
  for (const owner of state.owners) {
    assertOwner(owner?.ownerId);
    if (ownerIds.has(owner.ownerId) || typeof owner.currency !== "string" || !owner.currency || !owner.settings || !Array.isArray(owner.suppliers) || !Array.isArray(owner.bills) || !Array.isArray(owner.payments) || !owner.counters || typeof owner.counters !== "object") fail("Invalid or duplicate payables owner state");
    ownerIds.add(owner.ownerId);
    const supplierIds = new Set(); const billIds = new Set(); const billNumbers = new Set(); const keys = new Set(); const references = new Set();
    for (const supplier of owner.suppliers) {
      if (!supplier?.id || supplierIds.has(supplier.id) || supplier.ownerId !== owner.ownerId || !supplier.name || !Number.isSafeInteger(supplier.revision) || supplier.revision < 1 || typeof supplier.isActive !== "boolean") fail("Invalid payables supplier state");
      supplierIds.add(supplier.id);
    }
    for (const bill of owner.bills) {
      const number = bill?.number?.match(/^BILL-(\d{4})-(\d{6})$/); let total = 0;
      for (const line of bill?.lines ?? []) total += Number.isSafeInteger(line?.amountMinor) ? line.amountMinor : Number.NaN;
      const referenceKey = `${bill?.supplierId}:${bill?.invoiceReference?.toLowerCase()}`;
      if (!bill?.id || billIds.has(bill.id) || billNumbers.has(bill.number) || keys.has(bill.idempotencyKey) || references.has(referenceKey) || bill.ownerId !== owner.ownerId || !supplierIds.has(bill.supplierId) || !number || number[1] !== bill.issueDate?.slice(0, 4) || !Array.isArray(bill.lines) || !bill.lines.length || total !== bill.totalMinor || !Number.isSafeInteger(bill.outstandingMinor) || bill.outstandingMinor < 0 || bill.outstandingMinor > bill.totalMinor || !["pending_post", "unpaid", "partially_paid", "paid", "reversed"].includes(bill.status) || !bill.posting?.payableAccountId || !bill.posting?.expenseAccountId || (bill.status !== "pending_post" && !bill.ledgerJournalId) || (bill.status === "reversed") !== (bill.reversal?.status === "posted")) fail("Invalid payables bill state");
      validDate(bill.issueDate, "Bill issue date"); validDate(bill.dueDate, "Bill due date");
      billIds.add(bill.id); billNumbers.add(bill.number); keys.add(bill.idempotencyKey); references.add(referenceKey);
    }
    const paymentIds = new Set();
    for (const payment of owner.payments) {
      if (!payment?.id || paymentIds.has(payment.id) || keys.has(payment.idempotencyKey) || payment.ownerId !== owner.ownerId || !billIds.has(payment.billId) || !["pending_post", "posted"].includes(payment.status) || !Number.isSafeInteger(payment.amountMinor) || payment.amountMinor <= 0 || !PAYMENT_METHODS.has(payment.method) || !payment.posting?.payableAccountId || !payment.posting?.settlementAccountId || (payment.status === "posted") !== Boolean(payment.ledgerJournalId)) fail("Invalid payables payment state");
      validDate(payment.accountingDate, "Payment date"); paymentIds.add(payment.id); keys.add(payment.idempotencyKey); if (payment.reversal) keys.add(payment.reversal.idempotencyKey);
    }
    for (const bill of owner.bills) { const expected = clone(bill); refreshBill(owner, expected); if (expected.status !== bill.status || expected.outstandingMinor !== bill.outstandingMinor) fail("Invalid payables bill balance state"); }
  }
  return state;
}

export class PayablesStore {
  #pending = Promise.resolve();

  constructor({ stateFile, ledger, writeState = writeJsonAtomically, clock = () => new Date().toISOString() } = {}) {
    if (!ledger) throw new Error("Payables requires a ledger");
    this.stateFile = stateFile; this.ledger = ledger; this.writeState = writeState; this.clock = clock; this.owners = [];
  }

  async load() {
    if (!this.stateFile) return [];
    try { const state = JSON.parse(await readFile(this.stateFile, "utf8")); this.owners = clone(validateState(state).owners); }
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
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Payables account mappings are required");
    const accounts = this.ledger.listAccounts(ownerId, { includeInactive: true }); const byId = new Map(accounts.map((account) => [account.id, account]));
    const payable = byId.get(input.payableAccountId); const expense = byId.get(input.expenseAccountId); const settlement = byId.get(input.settlementAccountId);
    if (!payable || payable.type !== "liability") fail("Payable account must be an owner liability account");
    if (!expense || expense.type !== "expense") fail("Expense account must be an owner expense account");
    if (!settlement || settlement.type !== "asset") fail("Settlement account must be an owner asset account");
    // Optional: GST paid to suppliers (input tax credit) is an asset the owner claims back.
    const inputTax = input.inputTaxAccountId ? byId.get(input.inputTaxAccountId) : null;
    if (input.inputTaxAccountId && (!inputTax || inputTax.type !== "asset")) fail("GST input credit account must be an owner asset account");
    if (![payable, expense, settlement, ...(inputTax ? [inputTax] : [])].every((account) => account.isActive)) fail("Payables account mappings must be active");
    const currency = this.ledger.trialBalance(ownerId).functionalCurrency; if (!currency) fail("Initialize accounting before payables");
    return this.#commit((owners) => {
      let owner = ownerState(owners, ownerId); const now = this.clock();
      if (!owner) { owner = { ownerId, currency, settings: null, counters: {}, suppliers: [], bills: [], payments: [], createdAt: now, updatedAt: now }; owners.push(owner); }
      if (owner.currency !== currency) fail("Payables currency does not match the ledger");
      owner.settings = { payableAccountId: payable.id, expenseAccountId: expense.id, settlementAccountId: settlement.id, inputTaxAccountId: inputTax?.id ?? null }; owner.updatedAt = now; return owner.settings;
    });
  }

  settings(ownerId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.settings ?? null); }

  async createSupplier(ownerId, input) {
    assertOwner(ownerId); const fields = supplierInput(input);
    return this.#commit((owners) => {
      const owner = ownerState(owners, ownerId); if (!owner?.settings) fail("Configure payables before adding suppliers");
      if (owner.suppliers.some((supplier) => supplier.name.toLowerCase() === fields.name.toLowerCase())) fail("A supplier with that name already exists", 409);
      const now = this.clock(); const supplier = { id: randomUUID(), ownerId, ...fields, isActive: true, revision: 1, createdAt: now, updatedAt: now }; owner.suppliers.push(supplier); owner.updatedAt = now; return supplier;
    });
  }

  listSuppliers(ownerId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.suppliers ?? []); }

  async recordBill(ownerId, input) {
    assertOwner(ownerId); const owner = ownerState(this.owners, ownerId); if (!owner?.settings) fail("Configure payables before recording bills");
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Bill details are required");
    const supplier = owner.suppliers.find((item) => item.id === input.supplierId && item.isActive); if (!supplier) fail("Choose an active owner supplier");
    const invoiceReference = requiredText(input.invoiceReference, "Supplier invoice reference"); const issueDate = validDate(input.issueDate, "Issue date"); const dueDate = validDate(input.dueDate, "Due date"); if (dueDate < issueDate) fail("Due date cannot be before issue date");
    const { lines, totalMinor } = billLines(input.lines);
    // Each bill can go to its own expense account (rent, purchases, power) and say how much of
    // its total is GST the business can claim back; that part is posted to GST input credit.
    const expenseAccountId = input.expenseAccountId ?? owner.settings.expenseAccountId;
    const expenseAccount = this.ledger.listAccounts(ownerId).find((account) => account.id === expenseAccountId); if (!expenseAccount || expenseAccount.type !== "expense") fail("Choose an active expense account for this bill");
    const taxMinor = input.taxMinor ?? 0; if (!Number.isSafeInteger(taxMinor) || taxMinor < 0 || taxMinor >= totalMinor) fail("GST included must be zero or less than the bill total");
    const inputTaxAccountId = taxMinor ? owner.settings.inputTaxAccountId : null; if (taxMinor && !inputTaxAccountId) fail("Choose a GST input credit account in bill settings before recording GST");
    const notes = optionalText(input.notes, "Bill notes", 2000); const idempotencyKey = requiredText(input.idempotencyKey, "Idempotency key");
    const settlement = input.settlement == null ? null : { accountingDate: validDate(input.settlement.accountingDate, "Settlement date"), method: input.settlement.method, externalReference: optionalText(input.settlement.externalReference, "Settlement reference"), idempotencyKey: requiredText(input.settlement.idempotencyKey, "Settlement idempotency key") };
    if (settlement && settlement.accountingDate < issueDate) fail("Settlement date cannot be before bill issue date");
    this.ledger.assertPostingAllowed(ownerId, { accountingDate: issueDate, accountIds: [expenseAccountId, owner.settings.payableAccountId, ...(inputTaxAccountId ? [inputTaxAccountId] : [])] });
    const requestDigest = digest({ supplierId: supplier.id, invoiceReference, issueDate, dueDate, notes, lines, settlement, idempotencyKey, ...(input.expenseAccountId || taxMinor ? { expenseAccountId, taxMinor } : {}) });
    const staged = await this.#commit((owners) => {
      const current = ownerState(owners, ownerId); const byKey = current.bills.find((bill) => bill.idempotencyKey === idempotencyKey);
      if (byKey) { if (byKey.requestDigest !== requestDigest) fail("Idempotency key already refers to another bill", 409); return byKey; }
      if (current.bills.some((bill) => bill.supplierId === supplier.id && bill.invoiceReference.toLowerCase() === invoiceReference.toLowerCase())) fail("Supplier invoice reference already exists", 409);
      const year = issueDate.slice(0, 4); const sequence = (current.counters[year] ?? 0) + 1; if (sequence > 999999) fail("Bill number sequence is exhausted"); current.counters[year] = sequence;
      const now = this.clock(); const bill = { id: randomUUID(), ownerId, number: `BILL-${year}-${String(sequence).padStart(6, "0")}`, supplierId: supplier.id, supplierSnapshot: { name: supplier.name, gstin: supplier.gstin, email: supplier.email, phone: supplier.phone, address: supplier.address }, invoiceReference, issueDate, dueDate, notes, lines, totalMinor, outstandingMinor: totalMinor, currency: current.currency, idempotencyKey, requestDigest, taxMinor, posting: { payableAccountId: current.settings.payableAccountId, expenseAccountId, inputTaxAccountId }, requestedSettlement: settlement, status: "pending_post", ledgerJournalId: null, reversal: null, createdAt: now, updatedAt: now };
      current.bills.push(bill); current.updatedAt = now; return bill;
    });
    let bill = staged.status === "pending_post" ? await this.#postBill(ownerId, staged.id) : staged;
    if (settlement && bill.status !== "reversed") { await this.recordPayment(ownerId, bill.id, { ...settlement, amountMinor: bill.totalMinor }); bill = this.getBill(ownerId, bill.id); }
    return bill;
  }

  async #postBill(ownerId, billId) {
    const owner = ownerState(this.owners, ownerId); const bill = owner?.bills.find((item) => item.id === billId); if (!bill) fail("Bill not found", 404); if (bill.ledgerJournalId) return clone(bill);
    const journal = await this.ledger.post(ownerId, { accountingDate: bill.issueDate, description: `Supplier bill ${bill.number}: ${bill.supplierSnapshot.name}`, sourceReference: `payables:bill:${bill.id}`, idempotencyKey: `payables:bill:${bill.id}`, lines: [{ accountId: bill.posting.expenseAccountId, side: "debit", amountMinor: bill.totalMinor - (bill.taxMinor ?? 0) }, ...(bill.taxMinor ? [{ accountId: bill.posting.inputTaxAccountId, side: "debit", amountMinor: bill.taxMinor }] : []), { accountId: bill.posting.payableAccountId, side: "credit", amountMinor: bill.totalMinor }] });
    return this.#commit((owners) => { const currentOwner = ownerState(owners, ownerId); const current = currentOwner?.bills.find((item) => item.id === billId); if (!current) fail("Bill not found", 404); if (current.ledgerJournalId && current.ledgerJournalId !== journal.id) fail("Bill ledger receipt changed", 409); current.ledgerJournalId = journal.id; current.updatedAt = this.clock(); refreshBill(currentOwner, current); return current; });
  }

  async recordPayment(ownerId, billId, input) {
    assertOwner(ownerId); const owner = ownerState(this.owners, ownerId); const bill = owner?.bills.find((item) => item.id === billId); if (!bill) fail("Bill not found", 404); if (!bill.ledgerJournalId || bill.status === "reversed") fail("Bill is not payable");
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Payment details are required");
    const accountingDate = validDate(input.accountingDate, "Payment date"); if (accountingDate < bill.issueDate) fail("Payment date cannot be before bill issue date");
    const amountMinor = input.amountMinor; if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) fail("Payment amount must be a positive integer in minor units");
    if (!PAYMENT_METHODS.has(input.method)) fail("Payment method is invalid"); const externalReference = optionalText(input.externalReference, "Payment reference"); if (input.method !== "cash" && !externalReference) fail("A payment reference is required for non-cash payments");
    const idempotencyKey = requiredText(input.idempotencyKey, "Idempotency key");
    this.ledger.assertPostingAllowed(ownerId, { accountingDate, accountIds: [bill.posting.payableAccountId, owner.settings.settlementAccountId] });
    const requestDigest = digest({ billId, accountingDate, amountMinor, method: input.method, externalReference, idempotencyKey });
    const staged = await this.#commit((owners) => {
      const currentOwner = ownerState(owners, ownerId); const currentBill = currentOwner.bills.find((item) => item.id === billId); const byKey = currentOwner.payments.find((payment) => payment.idempotencyKey === idempotencyKey);
      if (byKey) { if (byKey.requestDigest !== requestDigest) fail("Idempotency key already refers to another payment", 409); return byKey; }
      if (amountMinor > reservedOutstanding(currentOwner, currentBill)) fail("Payment exceeds the outstanding bill balance", 409);
      const now = this.clock(); const payment = { id: randomUUID(), ownerId, billId, accountingDate, amountMinor, method: input.method, externalReference, idempotencyKey, requestDigest, posting: { payableAccountId: currentBill.posting.payableAccountId, settlementAccountId: currentOwner.settings.settlementAccountId }, status: "pending_post", ledgerJournalId: null, reversal: null, createdAt: now, updatedAt: now };
      currentOwner.payments.push(payment); currentOwner.updatedAt = now; return payment;
    });
    return staged.status === "posted" ? staged : this.#postPayment(ownerId, staged.id);
  }

  async #postPayment(ownerId, paymentId) {
    const owner = ownerState(this.owners, ownerId); const payment = owner?.payments.find((item) => item.id === paymentId); if (!payment) fail("Payment not found", 404); if (payment.ledgerJournalId) return clone(payment);
    const bill = owner.bills.find((item) => item.id === payment.billId);
    const journal = await this.ledger.post(ownerId, { accountingDate: payment.accountingDate, description: `Payment for ${bill.number}`, sourceReference: `payables:payment:${payment.id}`, idempotencyKey: `payables:payment:${payment.id}`, lines: [{ accountId: payment.posting.payableAccountId, side: "debit", amountMinor: payment.amountMinor }, { accountId: payment.posting.settlementAccountId, side: "credit", amountMinor: payment.amountMinor }] });
    return this.#commit((owners) => { const currentOwner = ownerState(owners, ownerId); const current = currentOwner?.payments.find((item) => item.id === paymentId); if (!current) fail("Payment not found", 404); if (current.ledgerJournalId && current.ledgerJournalId !== journal.id) fail("Payment ledger receipt changed", 409); current.ledgerJournalId = journal.id; current.status = "posted"; current.updatedAt = this.clock(); refreshBill(currentOwner, currentOwner.bills.find((item) => item.id === current.billId)); return current; });
  }

  async reversePayment(ownerId, paymentId, input) {
    assertOwner(ownerId); const owner = ownerState(this.owners, ownerId); const payment = owner?.payments.find((item) => item.id === paymentId); if (!payment) fail("Payment not found", 404); if (payment.status !== "posted") fail("Only a posted payment can be reversed");
    const accountingDate = validDate(input?.accountingDate, "Reversal date"); if (accountingDate < payment.accountingDate) fail("Reversal date cannot be before payment date"); const reason = requiredText(input?.reason, "Reversal reason", 500); const idempotencyKey = requiredText(input?.idempotencyKey, "Idempotency key");
    const requestDigest = digest({ accountingDate, reason, idempotencyKey });
    const staged = await this.#commit((owners) => { const current = ownerState(owners, ownerId).payments.find((item) => item.id === paymentId); if (current.reversal) { if (current.reversal.requestDigest !== requestDigest) fail("Payment is already reversed", 409); return current; } current.reversal = { accountingDate, reason, idempotencyKey, requestDigest, status: "pending_post", ledgerJournalId: null }; current.updatedAt = this.clock(); return current; });
    if (staged.reversal.status === "posted") return staged;
    return this.#postPaymentReversal(ownerId, paymentId);
  }

  async #postPaymentReversal(ownerId, paymentId) {
    const owner = ownerState(this.owners, ownerId); const payment = owner?.payments.find((item) => item.id === paymentId); if (!payment?.reversal) fail("Payment reversal not found", 404); if (payment.reversal.status === "posted") return clone(payment);
    const journal = await this.ledger.reverse(ownerId, payment.ledgerJournalId, { accountingDate: payment.reversal.accountingDate, reason: payment.reversal.reason, idempotencyKey: `payables:payment-reversal:${payment.id}` });
    return this.#commit((owners) => { const currentOwner = ownerState(owners, ownerId); const current = currentOwner.payments.find((item) => item.id === paymentId); current.reversal.status = "posted"; current.reversal.ledgerJournalId = journal.id; current.updatedAt = this.clock(); refreshBill(currentOwner, currentOwner.bills.find((item) => item.id === current.billId)); return current; });
  }

  async reverseBill(ownerId, billId, input) {
    assertOwner(ownerId); const owner = ownerState(this.owners, ownerId); const bill = owner?.bills.find((item) => item.id === billId); if (!bill) fail("Bill not found", 404); if (owner.payments.some((payment) => payment.billId === billId)) fail("A bill with payments cannot be reversed");
    const accountingDate = validDate(input?.accountingDate, "Reversal date"); if (accountingDate < bill.issueDate) fail("Reversal date cannot be before bill date"); const reason = requiredText(input?.reason, "Reversal reason", 500); const idempotencyKey = requiredText(input?.idempotencyKey, "Idempotency key");
    const requestDigest = digest({ accountingDate, reason, idempotencyKey });
    const staged = await this.#commit((owners) => { const current = ownerState(owners, ownerId).bills.find((item) => item.id === billId); if (current.reversal) { if (current.reversal.requestDigest !== requestDigest) fail("Bill is already reversed", 409); return current; } current.reversal = { accountingDate, reason, idempotencyKey, requestDigest, status: "pending_post", ledgerJournalId: null }; current.updatedAt = this.clock(); return current; });
    if (staged.reversal.status === "posted") return staged;
    return this.#postBillReversal(ownerId, billId);
  }

  async #postBillReversal(ownerId, billId) {
    const owner = ownerState(this.owners, ownerId); const bill = owner?.bills.find((item) => item.id === billId); if (!bill?.reversal) fail("Bill reversal not found", 404); if (bill.reversal.status === "posted") return clone(bill);
    const journal = await this.ledger.reverse(ownerId, bill.ledgerJournalId, { accountingDate: bill.reversal.accountingDate, reason: bill.reversal.reason, idempotencyKey: `payables:bill-reversal:${bill.id}` });
    return this.#commit((owners) => { const currentOwner = ownerState(owners, ownerId); const current = currentOwner.bills.find((item) => item.id === billId); current.reversal.status = "posted"; current.reversal.ledgerJournalId = journal.id; current.updatedAt = this.clock(); refreshBill(currentOwner, current); return current; });
  }

  getBill(ownerId, billId) { assertOwner(ownerId); return clone(ownerState(this.owners, ownerId)?.bills.find((bill) => bill.id === billId) ?? null); }
  billDetail(ownerId, billId) { const bill = this.getBill(ownerId, billId); if (!bill) return null; const owner = ownerState(this.owners, ownerId); return clone({ bill, payments: owner.payments.filter((payment) => payment.billId === billId) }); }
  listBills(ownerId, { cursor = 0, limit = 100 } = {}) { assertOwner(ownerId); if (!Number.isSafeInteger(cursor) || cursor < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) fail("Bill cursor and limit are invalid"); const data = ownerState(this.owners, ownerId)?.bills.slice(cursor, cursor + limit) ?? []; return clone({ data, nextCursor: (ownerState(this.owners, ownerId)?.bills.length ?? 0) > cursor + limit ? cursor + limit : null }); }

  aging(ownerId, { asOf } = {}) {
    assertOwner(ownerId); asOf = validDate(asOf, "Aging date"); const owner = ownerState(this.owners, ownerId); const buckets = Object.fromEntries(["current", "days1To30", "days31To60", "days61To90", "days91Plus"].map((key) => [key, { count: 0, totalMinor: 0, bills: [] }]));
    for (const bill of owner?.bills ?? []) if (bill.outstandingMinor > 0 && bill.status !== "pending_post" && bill.status !== "reversed") { const days = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${bill.dueDate}T00:00:00Z`)) / 86400000); const key = days <= 0 ? "current" : days <= 30 ? "days1To30" : days <= 60 ? "days31To60" : days <= 90 ? "days61To90" : "days91Plus"; buckets[key].count += 1; buckets[key].totalMinor += bill.outstandingMinor; buckets[key].bills.push(clone(bill)); }
    return { asOf, currency: owner?.currency ?? null, totalOutstandingMinor: Object.values(buckets).reduce((sum, bucket) => sum + bucket.totalMinor, 0), buckets };
  }

  async reconcilePending(ownerId) {
    assertOwner(ownerId); let reconciled = 0; let failed = 0;
    for (const bill of ownerState(this.owners, ownerId)?.bills ?? []) if (!bill.ledgerJournalId) { try { const posted = await this.#postBill(ownerId, bill.id); reconciled += 1; if (posted.requestedSettlement) await this.recordPayment(ownerId, posted.id, { ...posted.requestedSettlement, amountMinor: posted.totalMinor }); } catch { failed += 1; } }
    for (const payment of ownerState(this.owners, ownerId)?.payments ?? []) if (!payment.ledgerJournalId) { try { await this.#postPayment(ownerId, payment.id); reconciled += 1; } catch { failed += 1; } }
    for (const payment of ownerState(this.owners, ownerId)?.payments ?? []) if (payment.reversal?.status === "pending_post") { try { await this.#postPaymentReversal(ownerId, payment.id); reconciled += 1; } catch { failed += 1; } }
    for (const bill of ownerState(this.owners, ownerId)?.bills ?? []) if (bill.reversal?.status === "pending_post") { try { await this.#postBillReversal(ownerId, bill.id); reconciled += 1; } catch { failed += 1; } }
    return { reconciled, failed };
  }

  exportData(ownerId) { assertOwner(ownerId); const owner = ownerState(this.owners, ownerId); return owner ? clone({ settings: owner.settings, suppliers: owner.suppliers, bills: owner.bills, payments: owner.payments }) : { settings: null, suppliers: [], bills: [], payments: [] }; }
}
