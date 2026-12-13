# Spec: Bank reconciliation

## Objective

Deliver the `bank-reconciliation` module from `CAPABILITY_MAP.md`. An owner imports a bank statement (CSV) for one bank account in the ledger, confirms which statement lines match journals already in the books, records bank-only items (fees, interest) as new journals, and completes the statement with an immutable reconciliation receipt. The books then provably agree with the bank, or the owner sees exactly which items do not.

This is standard small-business bookkeeping in Zoho Books, TallyPrime and Odoo, and the step the payables spec deferred ("Bank reconciliation will consume these immutable payment records").

### In scope

- CSV statement import for an active **asset** ledger account the owner chooses as the bank.
- Flexible headers (date / description or narration / amount, or separate debit and credit columns / reference) and an owner-chosen date order (DMY default, YMD, MDY).
- Opening and closing balances entered by the owner; the import is refused unless the lines sum exactly to closing minus opening.
- Exact duplicate statements for the same account are refused.
- Match suggestions: same signed bank effect, within 7 days, closest date first, never reusing a journal. Suggestions are proposals; the owner confirms each match.
- Manual match and unmatch while the statement is open.
- Bank-only items: post a journal against an owner-chosen counter account (bank fee → expense, interest → revenue), then match it.
- Completion: every line matched → immutable receipt with statement digest, matched pairs, ledger bank balance through the statement end, and outstanding (uncleared) ledger items.
- Authenticated API, workspace export, Guide help and a responsive dashboard page.

### Explicitly out of scope

- Live bank feeds, scraping, Open Banking/AA consent, or storing bank credentials.
- OFX/MT940/PDF statements, multiple currencies, many-to-one or split matches.
- Automatic matching without owner confirmation.

## Tech stack

Node.js ESM, `node:test`, atomic JSON state, existing `LedgerStore`; React dashboard. No new dependencies.

## Commands

- Focused: `node --test tests/bank-reconciliation-store.test.mjs tests/bank-reconciliation-api.test.mjs`
- Foundation: `npm run test:foundation`
- Build: `npm run build:dashboard`

## Project structure

- `core/accounting/bank-reconciliation-store.mjs` — CSV parsing, validation, matching, adjustments, receipts.
- `apps/server.mjs` — routes under `/api/bank-reconciliation`, audit events, export.
- `apps/dashboard/src/core/bank-reconciliation/BankReconciliationPage.jsx` — import, match, complete.
- `tests/bank-reconciliation-*.test.mjs`.

## Boundaries

- Always: integer minor units; signed bank effect (debit to the bank account is money in); owner isolation; idempotent adjustment journals; owner confirmation for every match and adjustment.
- Ask first: new statement formats, auto-matching, external bank providers.
- Never: infer that money moved without a statement line; mutate posted journals; change a completed statement; let one journal satisfy two statement lines.

## Success criteria

- Import refuses unbalanced, duplicate, empty, oversized (>5000 lines) or non-asset-account statements.
- Suggestions only pair equal signed amounts within 7 days and never reuse a journal or a reversed pair.
- An adjustment posts a balanced journal on the bank account and matches it; retrying it never posts twice.
- Completion is refused while any line is unmatched; afterwards the statement is immutable and its receipt is verifiable.
- Tests prove the above plus owner isolation and restart durability.
