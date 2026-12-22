# Spec: Expenses and payables

## Objective

Deliver the `expenses-payables` module from `CAPABILITY_MAP.md` for local-first small businesses. An owner can maintain suppliers, record a supplier bill or paid expense, see what is due, record partial or full payments, and correct financial mistakes through linked reversals. Every posted record is owner-scoped, restart-safe, exportable and backed by the existing immutable double-entry ledger.

This closes a baseline gap documented by current official product material from [Zoho Books](https://www.zoho.com/in/books/accounting-software/bills/), [TallyPrime](https://help.tallysolutions.com/accounting-in-tally-prime/) and [Odoo](https://www.odoo.com/documentation/19.0/applications/finance/accounting/vendor_bills.html): supplier bills, outstanding payables, partial payments and aging are standard small-business accounting workflows.

### In scope

- Owner-scoped suppliers with name, optional GSTIN, contact details and payment terms.
- Configurable accounts-payable, default expense and settlement account mappings.
- Supplier bills with immutable supplier and line snapshots, unique supplier invoice reference, issue/due dates and integer minor-unit totals.
- Direct paid expenses using the same bill contract with immediate settlement.
- Partial and full owner-confirmed payments by cash, bank or external reference.
- Payment reversal and unpaid-bill reversal through linked immutable ledger reversals.
- AP aging buckets and overdue task generation.
- Authenticated API, workspace export and a responsive local desktop UI.

### Explicitly out of scope for this slice

- Bank feeds, bank-statement import or automatic reconciliation.
- AI extraction, receipt/bill attachments and external document storage. (Added 2026-12-22: an owner can fill the bill form from a photo using the bundled offline text reader, PP-OCRv6 tiny; the picture is not stored and nothing posts without the owner's submit.)
- Purchase orders, inventory receipts, landed cost, recurring bills and vendor credits.
- GST return filing, tax advice, external payments or storage of bank/card credentials.
- Multiple currencies or exchange-rate accounting.

## Tech stack

- Node.js 24 ESM, built-in `node:test`, atomic JSON state and the existing `LedgerStore`.
- React 18/Vite dashboard and the existing authenticated JSON API.
- No new runtime dependencies.

## Commands

- Focused tests: `node --test tests/payables-store.test.mjs tests/payables-api.test.mjs`
- Foundation tests: `npm run test:foundation`
- Lint: `npm run lint`
- Dashboard build: `npm run build`
- Desktop tests: `npm run test:desktop`

## Project structure

- `core/accounting/payables-store.mjs` — validation, durable state, ledger orchestration and aging.
- `apps/server.mjs` — authenticated payables routes, audit events, tasks and export.
- `apps/dashboard/src/core/payables/PayablesPage.jsx` — supplier, bill, payment and aging workflow.
- `apps/dashboard/src/services/api.js` and `apps/dashboard/src/app/App.jsx` — client contract and route.
- `tests/payables-*.test.mjs` — store and real-server acceptance.

## Code style

Use the established financial-store pattern: validate before staging, persist a `pending_post` record, post an idempotent ledger journal, then attach the immutable journal receipt.

```js
const bill = await payables.recordBill(ownerId, {
  supplierId,
  invoiceReference: "SUP-1042",
  issueDate: "2026-11-27",
  dueDate: "2026-12-27",
  lines: [{ description: "Shop rent", amountMinor: 250000 }],
  idempotencyKey: "supplier-bill:SUP-1042",
});
```

## Testing strategy

- Unit/store tests prove validation, exact balanced postings, idempotency, owner isolation, partial/full settlement, reversals, aging, concurrency and restart recovery.
- Real-server tests prove authentication, HTTP contracts, audit events, overdue tasks and workspace export.
- Dashboard lint/build prove the UI compiles; packaged/browser acceptance remains a release checkpoint.
- Tests use synthetic temporary workspaces and never the owner `data` directory.

## Boundaries

- Always: integer minor units; active owner ledger accounts; immutable posted snapshots; idempotency; atomic state writes; owner isolation; explicit payment confirmation.
- Ask first: adding dependencies, changing ledger semantics, adding external payment/bank providers, or expanding statutory tax claims.
- Never: mutate/delete a posted journal; infer that money moved; store card/bank credentials; fabricate GST compliance; let one owner discover another owner's records.

## Success criteria

- A configured owner can create a supplier and post a bill as debit expense / credit accounts payable.
- A payment posts debit accounts payable / credit settlement asset and derives unpaid, partially paid or paid status without overpayment.
- Payment reversal and unpaid-bill reversal create linked ledger reversals and restore derived balances.
- Aging totals reconcile exactly to bill outstanding balances across current, 1–30, 31–60, 61–90 and 91+ day buckets.
- Interrupted posting is restart-reconcilable and duplicate/concurrent requests cannot duplicate or over-settle a bill.
- The authenticated UI supports configuration, supplier creation, bill capture, payment, aging and overdue follow-up.
- Focused, foundation, lint, build and desktop test gates pass before the module is marked complete.

## Open questions

- Receipt attachments, recurring supplier bills and GST input-credit fields belong to follow-on specs after this accounting foundation is accepted.
- Bank reconciliation will consume these immutable payment records through the separate `bank-reconciliation` module.
