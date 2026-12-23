import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeJsonAtomically } from "../storage/atomic-json.mjs";

const clone = structuredClone;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const DAY = 86_400_000;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const nextMonth = (month) => { const [year, number] = month.split("-").map(Number); return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`; };
// The 31st becomes the last day in a shorter month.
const dateIn = (month, day) => { const [year, number] = month.split("-").map(Number); return `${month}-${String(Math.min(day, new Date(Date.UTC(year, number, 0)).getUTCDate())).padStart(2, "0")}`; };

// What to fill in again next month, copied from a bill the owner already recorded.
function draftFrom(kind, source) {
  if (kind === "sale") {
    if (source.status !== "issued") fail("Only an issued bill can repeat");
    if (source.totals.cessMinor) fail("A bill with cess cannot repeat");
    return { name: source.customerSnapshot.name, draft: { mode: source.mode, reverseCharge: source.reverseCharge === true, placeOfSupplyStateCode: source.placeOfSupplyStateCode, settlement: source.settlement, customer: source.customerSnapshot, notes: source.notes, lines: source.lines.map(({ description, hsnSac, quantity, unitMinor, discountMinor, gstRateBasisPoints }) => ({ description, hsnSac, quantity, unitMinor, discountMinor, gstRateBasisPoints })) } };
  }
  if (!source.ledgerJournalId || source.status === "reversed") fail("Only a recorded bill can repeat");
  return { name: source.supplierSnapshot.name, draft: { supplierId: source.supplierId, description: source.lines[0].description, amountMinor: source.totalMinor, taxMinor: source.taxMinor ?? 0, expenseAccountId: source.posting.expenseAccountId, notes: source.notes } };
}

// Monthly repeats. Nothing here records a bill: it only says which months are waiting. A month is
// finished when a bill exists with that month's key, or when the owner skips it.
export class RecurringStore {
  #pending = Promise.resolve();
  constructor({ stateFile, writeState = writeJsonAtomically }) { this.stateFile = stateFile; this.writeState = writeState; this.items = []; }
  async load() {
    try {
      const state = JSON.parse(await readFile(this.stateFile, "utf8"));
      if (state?.schemaVersion !== 1 || !Array.isArray(state.items) || state.items.some((item) => typeof item?.id !== "string" || typeof item.ownerId !== "string" || !["sale", "bill"].includes(item.kind) || !Number.isInteger(item.day) || !/^\d{4}-\d{2}$/.test(item.fromMonth ?? "") || !Array.isArray(item.skipped) || !item.draft)) fail("Invalid recurring bills state");
      this.items = state.items;
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  #commit(change) { const pending = this.#pending.catch(() => {}).then(async () => { const items = clone(this.items); const result = change(items); await this.writeState(this.stateFile, { schemaVersion: 1, items }); this.items = items; return clone(result); }); this.#pending = pending; return pending; }

  list(ownerId) { return clone(this.items.filter((item) => item.ownerId === ownerId)); }

  async repeat(ownerId, { kind, source, today }) {
    const { name, draft } = draftFrom(kind, source);
    // The next month after the bill, but never months that passed before the owner asked.
    const after = nextMonth(source.issueDate.slice(0, 7)); const current = today.slice(0, 7);
    const item = { id: randomUUID(), ownerId, kind, sourceId: source.id, name, day: Number(source.issueDate.slice(8)), dueInDays: source.dueDate ? daysBetween(source.issueDate, source.dueDate) : 0, fromMonth: after > current ? after : current, skipped: [], draft };
    return this.#commit((items) => { if (items.some((other) => other.ownerId === ownerId && other.kind === kind && other.sourceId === source.id)) fail("This bill already repeats every month", 409); items.push(item); return item; });
  }

  // recorded: idempotency keys of every bill the owner has. today: YYYY-MM-DD on this computer.
  due(ownerId, { recorded, today }) {
    const waiting = [];
    for (const item of this.items) {
      if (item.ownerId !== ownerId) continue;
      for (let month = item.fromMonth; dateIn(month, item.day) <= today; month = nextMonth(month)) {
        const key = `recurring:${item.id}:${month}`; const issueDate = dateIn(month, item.day);
        if (!item.skipped.includes(month) && !recorded.has(key)) waiting.push({ id: item.id, kind: item.kind, name: item.name, month, key, issueDate, dueDate: addDays(issueDate, item.dueInDays), draft: item.draft });
      }
    }
    return clone(waiting.sort((a, b) => a.issueDate.localeCompare(b.issueDate)));
  }

  async skip(ownerId, id, month) { return this.#commit((items) => { const item = items.find((other) => other.ownerId === ownerId && other.id === id); if (!item) fail("Repeating bill not found", 404); if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < item.fromMonth) fail("Choose a month to skip"); if (!item.skipped.includes(month)) item.skipped.push(month); return item; }); }
  async stop(ownerId, id) { return this.#commit((items) => { const index = items.findIndex((item) => item.ownerId === ownerId && item.id === id); if (index < 0) fail("Repeating bill not found", 404); return items.splice(index, 1)[0]; }); }
}
