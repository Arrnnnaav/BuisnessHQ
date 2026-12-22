import { mergeRecordSnapshots, resolveRecordConflicts } from "./record-merge.mjs";
import { isDeepStrictEqual } from "node:util";
import { quoteLines } from "../data/quote-money.mjs";
import { quoteReceiptHash } from "../data/quote-receipt.mjs";

// Preview only. This does not authenticate packets or write customer data.
// Before applying, a future caller must bind both sets of choices to the exact
// authenticated remote packet and unchanged local snapshot the owner reviewed.
// Callers must select only these kinds and preserve all other collections.
const kinds = new Set(["contacts", "leads", "quotes", "appointments"]);
const validSnapshot = (snapshot, fields, { requiredName = false, max = 500 } = {}) => {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  if (requiredName && (typeof snapshot.name !== "string" || !snapshot.name.trim())) return false;
  return fields.every((field) => snapshot[field] == null || (typeof snapshot[field] === "string" && snapshot[field].length <= max));
};

function relationships(records, includeProjects) {
  const byId = new Map(records.map((record) => [record.id, record]));
  const problems = [];
  const emails = new Map();
  for (const record of records) {
    if (!kinds.has(record.kind) && !(includeProjects && record.kind === "projects")) throw new Error("Unsupported customer sync record kind");
    if (record.kind === "quotes") {
      if (!["draft", "approved", "accepted", "declined"].includes(record.status)) throw new Error("Invalid quote status in customer sync");
      const money = quoteLines(record.lines, record.currency);
      if (money.totalMinor !== record.totalMinor || money.fractionDigits !== record.fractionDigits || !isDeepStrictEqual(money.lines, record.lines)) throw new Error("Invalid quote totals in customer sync");
      if (record.status !== "draft" && (!validSnapshot(record.contactSnapshot, ["name", "company", "email", "phone"], { requiredName: true }) || (record.sellerSnapshot != null && !validSnapshot(record.sellerSnapshot, ["businessName", "legalName", "email", "phone", "address", "city", "state", "country", "postalCode"])) || typeof record.approvedAt !== "string" || !Number.isFinite(Date.parse(record.approvedAt)) || new Date(record.approvedAt).toISOString() !== record.approvedAt || record.approvedBy !== record.tenantId || !/^[a-f0-9]{64}$/.test(record.approvedHash ?? "") || quoteReceiptHash(record) !== record.approvedHash)) throw new Error("Invalid approved quote receipt in customer sync");
      if (["accepted", "declined"].includes(record.status) && (typeof record.acceptanceNote !== "string" || !record.acceptanceNote.trim())) throw new Error("Missing quote decision evidence in customer sync");
    }
    if (record.kind === "contacts") {
      if (typeof record.email !== "string") throw new Error("Invalid contact email in sync snapshot");
      const email = record.email.trim().toLowerCase();
      if (email && emails.has(email)) problems.push({ kind: "duplicate-contact-email", ids: [emails.get(email), record.id].sort() });
      else if (email) emails.set(email, record.id);
      continue;
    }
    const contact = byId.get(record.contactId);
    if ((record.kind !== "projects" || record.contactId) && (!contact || contact.kind !== "contacts")) problems.push({ kind: "missing-contact", ids: [record.id, record.contactId].filter(Boolean).sort() });
    if (record.leadId) {
      const lead = byId.get(record.leadId);
      if (!lead || lead.kind !== "leads" || lead.contactId !== record.contactId) problems.push({ kind: "invalid-linked-lead", ids: [record.id, record.leadId].sort() });
    }
  }
  const appointments = records.filter((record) => record.kind === "appointments" && !["completed", "cancelled"].includes(record.status) && !(record.status === "planned" && record.booking?.pending === true));
  for (const appointment of appointments) {
    if (!Number.isFinite(Date.parse(appointment.startAt)) || !Number.isFinite(Date.parse(appointment.endAt)) || Date.parse(appointment.endAt) <= Date.parse(appointment.startAt)) throw new Error("Invalid appointment in sync snapshot");
  }
  appointments.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || a.id.localeCompare(b.id));
  for (let i = 0; i < appointments.length; i++) for (let j = i + 1; j < appointments.length && Date.parse(appointments[j].startAt) < Date.parse(appointments[i].endAt); j++) {
    if (problems.length >= 1000) throw new Error("Too many customer sync conflicts to preview");
    problems.push({ kind: "overlapping-appointments", ids: [appointments[i].id, appointments[j].id].sort() });
  }
  return problems;
}

function preserveQuoteHistory(merged, snapshots) {
  const results = new Map(merged.map((record) => [record.id, record]));
  for (const quote of snapshots.flat().filter((record) => record.kind === "quotes" && record.status !== "draft")) {
    const result = results.get(quote.id);
    if (!result || result.kind !== "quotes" || result.approvedHash !== quote.approvedHash || result.approvedAt !== quote.approvedAt || result.approvedBy !== quote.approvedBy || result.contactId !== quote.contactId || result.status === "draft" || (["accepted", "declined"].includes(quote.status) && (result.status !== quote.status || result.acceptanceNote !== quote.acceptanceNote))) throw new Error("Approved quote history cannot be removed or rewritten by sync");
  }
}

// Project-aware sync uses a separately versioned transfer scope. Existing
// pairings keep the original scope until a deliberate transition is available.
export function previewCustomerWorkMerge({ tenantId, base, local, remote, choices = null, relationshipChoices = null, includeProjects = false }) {
  if (typeof includeProjects !== "boolean") throw new Error("Invalid customer sync scope");
  const input = { tenantId, base, local, remote };
  const preview = mergeRecordSnapshots(input);
  for (const snapshot of [base, local, remote]) if (relationships(snapshot, includeProjects).length) throw new Error("Customer sync input has invalid relationships");
  const kindsById = new Map();
  for (const record of [...base, ...local, ...remote]) {
    if (kindsById.has(record.id) && kindsById.get(record.id) !== record.kind) throw new Error("Customer sync record kind cannot change");
    kindsById.set(record.id, record.kind);
  }
  for (const prior of base.filter((record) => record.kind === "quotes" && record.status !== "draft")) {
    for (const snapshot of [local, remote]) {
      const next = snapshot.find((record) => record.id === prior.id);
      if (!next || next.kind !== "quotes" || next.approvedHash !== prior.approvedHash || next.approvedAt !== prior.approvedAt || next.approvedBy !== prior.approvedBy || next.contactId !== prior.contactId || next.status === "draft" || (["accepted", "declined"].includes(prior.status) && (next.status !== prior.status || next.acceptanceNote !== prior.acceptanceNote))) throw new Error("Approved quote history cannot be removed or rewritten by sync");
    }
  }
  if (preview.conflicts.length && !choices) return { merged: null, conflicts: preview.conflicts };
  let merged = choices ? resolveRecordConflicts({ ...input, choices }) : preview.merged;
  let problems = relationships(merged, includeProjects);
  if (relationshipChoices !== null) {
    const affected = new Set(problems.flatMap((problem) => problem.ids));
    if (!Array.isArray(relationshipChoices) || !affected.size || relationshipChoices.length !== affected.size) throw new Error("Choose a side for every affected customer record");
    const selected = new Map();
    for (const choice of relationshipChoices) {
      if (!choice || !affected.has(choice.id) || selected.has(choice.id) || !["local", "remote"].includes(choice.side)) throw new Error("Invalid customer relationship choice");
      selected.set(choice.id, choice.side);
    }
    if (selected.size !== affected.size) throw new Error("Choose a side for every affected customer record");
    const left = new Map(local.map((record) => [record.id, record]));
    const right = new Map(remote.map((record) => [record.id, record]));
    const result = new Map(merged.map((record) => [record.id, record]));
    for (const [id, side] of selected) {
      const value = (side === "local" ? left : right).get(id);
      if (value) result.set(id, value); else result.delete(id);
    }
    merged = [...result.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    problems = relationships(merged, includeProjects);
  }
  if (!problems.length) preserveQuoteHistory(merged, [base, local, remote]);
  return structuredClone({ merged: problems.length ? null : merged, conflicts: problems });
}
