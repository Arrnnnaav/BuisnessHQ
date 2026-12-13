# Spec: financial-core

**Module:** `financial-core`

**Status:** approved 26 November 2026

**Capability map:** [CAPABILITY_MAP.md](CAPABILITY_MAP.md)

## Objective

Provide a tenant-scoped, local-first double-entry accounting foundation that every invoice, expense, POS sale, refund, inventory movement and financial report can safely use. An owner must be able to create and inspect accounts, post balanced journals exactly once, close periods, reverse errors without rewriting history, restart the desktop and recover the same ledger from an encrypted backup.

This module is an accounting record system, not a tax-filing, payroll, banking or payment-processing service.

## Approved assumptions

- One owner-scoped ledger and one functional currency per workspace.
- The workspace profile currency becomes the functional currency when the ledger is initialized and cannot change after the first posting.
- Accrual accounting is the canonical ledger basis. Later reports may derive a cash view from settlement records.
- Source documents may eventually use another transaction currency, but downstream modules must translate to functional-currency minor units before posting. Exchange-rate policy does not belong in this module.
- Every amount is a nonnegative safe integer in functional-currency minor units. Debit or credit is represented by an explicit side, never by the sign of a number.
- Local JSON persistence remains the first runtime adapter and supports one BusinessOS process. Shared/hosted writers require a transactional database adapter before enablement.

## Domain contract

### Account

An account has:

- immutable `id`, `code`, `type`, `createdAt` and `createdBy`;
- mutable `name`, `description`, `isActive` and `revision` before archival constraints apply;
- one type from `asset`, `liability`, `equity`, `revenue`, or `expense`;
- a unique normalized code per tenant, 1–32 visible characters;
- no deletion after any posting references it; inactive accounts remain reportable.

System accounts use reserved codes and cannot change type. Owners may add accounts but cannot reuse an existing or archived code.

### Journal entry

A journal entry has:

- immutable tenant, sequence number, accounting date, description, source reference, idempotency key, creation metadata and posting lines;
- at least two lines;
- each line references an active account at posting time and has one explicit side plus a positive safe-integer amount;
- total debits exactly equal total credits and are greater than zero;
- one functional currency matching the initialized ledger;
- a deterministic request digest so reuse of an idempotency key with different content fails;
- an integrity digest linked to the previous posted entry for tamper detection;
- optional `reversalOf` or `reversedBy` links, never an in-place mutation.

Entries are posted atomically. Draft journals are outside the authoritative ledger and will be specified with their owning feature.

### Fiscal period

A fiscal period has a start date, end date and `open` or `locked` state. Dates cannot overlap. Posting into a locked period is refused. Unlocking a period is not part of the initial API; a later explicit administrative workflow must preserve an audit receipt.

### Ledger state

The persisted schema includes `schemaVersion`, `functionalCurrency`, accounts, periods, posted entries, next sequence and integrity head. Unknown/corrupt schemas fail closed and are not overwritten.

## Interface contract

The first slice exposes an internal `LedgerStore` used by later server routes:

```js
const ledger = new LedgerStore({ stateFile });
await ledger.load();
await ledger.initialize(ownerId, { functionalCurrency, accounts });
await ledger.createAccount(ownerId, input);
await ledger.post(ownerId, journalInput);
ledger.listAccounts(ownerId, { includeInactive: false });
ledger.listEntries(ownerId, { accountId, from, to, cursor, limit });
ledger.trialBalance(ownerId, { through });
await ledger.lockPeriod(ownerId, { start, end });
ledger.verifyIntegrity(ownerId);
```

All returned records are detached snapshots. Lists are deterministically ordered and bounded. Mutations serialize within the local process, persist before memory commit and return a conflict for stale or duplicate intent.

Future HTTP endpoints will use plural nouns, stable response shapes, authenticated owner scope, cursor pagination and an idempotency key for posting. They will not expose persistence paths or raw internal errors.

## Threat and failure model

| Risk | Required behavior |
| --- | --- |
| Cross-tenant record access | Every read and mutation requires owner scope; foreign ids appear missing. |
| Unbalanced or overflowed journal | Reject before persistence with no state change. |
| Duplicate/retried posting | Same key and digest returns the original entry; same key with different content is a conflict. |
| Concurrent postings | Sequence, previous digest and state commit are serialized; no duplicate sequence is possible. |
| Crash or disk-full during save | Atomic writer leaves the last complete state readable; memory does not advance. |
| Corrupt ledger file | Startup fails closed and preserves the file for recovery. |
| Backdating into a locked period | Reject without creating an entry. |
| Record tampering | Integrity verification identifies the first broken sequence and never silently repairs it. |
| Account deletion hiding history | Referenced accounts cannot be deleted; archival preserves reports. |
| Sensitive data leakage | Descriptions are length-bounded; no credentials or card data are accepted or logged. |

## Tech stack and project structure

- Node.js ES modules and built-in `node:test`/`assert`.
- Existing `writeJsonAtomically` persistence primitive; no new dependency.
- `core/accounting/ledger-store.mjs` — domain validation, state transitions and queries.
- `core/accounting/ledger-integrity.mjs` — canonical entry digest and chain verification.
- `tests/ledger-store.test.mjs` — focused behavioral, concurrency, restart and failure tests.
- `core/runtime/index.mjs` — additive export after the store contract passes.

## Code style

Use explicit, small domain operations and integer arithmetic:

```js
const amountMinor = input.amountMinor;
if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
  throw new Error("Journal amounts must be positive whole minor units");
}
```

Names describe accounting intent. No generic `data`, floating-point conversion, silent coercion or mutable returned state.

## Commands

```powershell
# Focused red/green loop
node --test tests/ledger-store.test.mjs

# Project gates
npm test
npm run test:desktop
npm run lint
npm run build
```

## Testing strategy

- Unit cases for account, date, currency, line and balance validation.
- Store integration cases for initialization, posting, idempotency, reversal, locking, pagination and tenant isolation.
- Adversarial cases for overflow, corrupt state, digest tampering, concurrent posting and failed persistence.
- Restart test proving exact sequence, balances and integrity head survive reload.
- Later quote/POS modules must add their own API/UI/E2E tests; they cannot replace ledger tests.

## Boundaries

### Always

- Validate every external record before it reaches ledger state.
- Persist a complete next snapshot before committing it in memory.
- Preserve exact integer balance and immutable posted history.
- Include ledger state in encrypted backup/restore and owner export before customer enablement.
- Record owner-scoped audit events when server routes are added.

### Require a separate approved specification

- Changing the functional currency after posting.
- Foreign-exchange gain/loss policy.
- Country-specific chart templates, tax returns or statutory reports.
- Bank feeds, payment processors, card-present hardware or fiscal printers.
- Multi-user posting and hosted/shared writers.

### Never

- Store card numbers, bank credentials or provider secrets in ledger records.
- Delete or edit a posted entry.
- use floating-point arithmetic for money.
- Auto-repair corruption, invent a balancing line or post an AI-generated journal without deterministic validation and owner authority.

## Success criteria

- A synthetic owner can initialize a functional-currency ledger and a valid chart of accounts.
- Balanced postings receive monotonically increasing sequence numbers and survive restart.
- Concurrent identical intent posts once; conflicting reuse fails; distinct concurrent entries receive unique ordered sequences.
- Unbalanced, overflowed, foreign-tenant, inactive-account and locked-period postings leave state unchanged.
- A posted error can be corrected only by one linked reversal entry, and a reversal cannot be duplicated.
- Trial balance totals remain equal after postings and reversals.
- Integrity verification passes for valid history and identifies tampering.
- Full project tests, desktop tests, lint and dashboard build pass without new dependencies.

## Open questions deferred to downstream modules

- Country-specific tax codes and invoice requirements.
- Opening-balance import UX and accountant review workflow.
- Cash versus accrual presentation choices in reports.
- Supported bank statement formats and reconciliation tolerances.
- Payment provider, POS hardware and receipt-printer selection.
