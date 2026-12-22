import { createHash } from "node:crypto";

const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function journalRequestDigest(input) {
  return digest({
    accountingDate: input.accountingDate,
    description: input.description,
    sourceReference: input.sourceReference,
    functionalCurrency: input.functionalCurrency,
    lines: input.lines.map(({ accountId, side, amountMinor }) => ({ accountId, side, amountMinor })),
  });
}

export function journalIntegrityDigest(entry, previousDigest = null) {
  return digest({
    previousDigest,
    id: entry.id,
    ownerId: entry.ownerId,
    sequence: entry.sequence,
    accountingDate: entry.accountingDate,
    description: entry.description,
    sourceReference: entry.sourceReference,
    idempotencyKey: entry.idempotencyKey,
    requestDigest: entry.requestDigest,
    functionalCurrency: entry.functionalCurrency,
    totalMinor: entry.totalMinor,
    lines: entry.lines.map(({ accountId, side, amountMinor }) => ({ accountId, side, amountMinor })),
    createdAt: entry.createdAt,
    createdBy: entry.createdBy,
    reversalOf: entry.reversalOf ?? null,
  });
}

export function verifyJournalChain(entries, expectedHead = null) {
  let previousDigest = null;
  let expectedSequence = 1;
  for (const entry of entries) {
    if (entry.sequence !== expectedSequence || entry.previousDigest !== previousDigest || journalIntegrityDigest(entry, previousDigest) !== entry.integrityDigest) {
      return { valid: false, sequence: expectedSequence };
    }
    previousDigest = entry.integrityDigest;
    expectedSequence++;
  }
  if (previousDigest !== expectedHead) return { valid: false, sequence: entries.length ? entries.at(-1).sequence : 0 };
  return { valid: true, entries: entries.length, head: previousDigest };
}
