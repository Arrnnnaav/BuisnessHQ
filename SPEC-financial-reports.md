# Spec: Financial reports

## Objective

Deliver the first `financial-reports` slice from `CAPABILITY_MAP.md`: turn the existing owner-scoped immutable ledger into understandable general-ledger, profit-and-loss and balance-sheet reports. Reports are read-only derivations, use integer minor units, include reversals naturally, support date filters and export reviewable CSV without changing accounting records.

### In scope

- General ledger by account with opening balance, period debits/credits, closing balance and journal drill-down.
- Profit and loss for a selected inclusive period, grouped into revenue and expense accounts with net profit/loss.
- Balance sheet as of a selected date, grouped into assets, liabilities and equity with current earnings shown separately.
- Honest balance checks and explicit empty/uninitialized states.
- Authenticated owner-isolated JSON API, safe CSV export and responsive desktop UI.

### Out of scope for this slice

- Cash-flow classification, budgets, forecasts, tax returns and statutory filing.
- Account subtypes, departments, cost centres, consolidation and multi-currency translation.
- Comparative periods and custom report builders.

## Tech stack

- Node.js 24 ESM with pure reporting functions over `LedgerStore.exportData()`.
- Built-in `node:test`; React 18/Vite dashboard; no new dependencies.

## Commands

- Focused tests: `node --test tests/financial-reports.test.mjs tests/financial-reports-api.test.mjs`
- Foundation tests: `npm run test:foundation`
- Full tests: `npm test`
- Lint: `npm run lint`
- Build: `npm run build`
- Desktop tests: `npm run test:desktop`

## Project structure

- `core/accounting/financial-reports.mjs` — pure report derivation and CSV generation.
- `apps/server.mjs` — authenticated report and export routes.
- `apps/dashboard/src/core/financial-reports/FinancialReportsPage.jsx` — filters, summaries and drill-down.
- `tests/financial-reports*.test.mjs` — pure and real-server acceptance.

## Code style

Reports accept a detached ledger snapshot and return detached, explicit values:

```js
const report = buildFinancialReports(ledger.exportData(ownerId), {
  from: "2026-04-01",
  to: "2027-03-31",
});
```

Natural balances are positive for their normal side: debit for assets/expenses and credit for liabilities/equity/revenue. Raw debit and credit totals remain present for auditability.

## Testing strategy

- Pure tests prove date boundaries, opening/closing balances, reversal handling, natural-side signs, retained current earnings and balance-sheet equality.
- CSV tests prove escaping and spreadsheet-formula neutralization.
- Real-server tests prove authentication, owner isolation, validation, content disposition, audit events and no ledger mutation.
- Full foundation, lint, build and desktop gates run before completion.

## Boundaries

- Always: derive from verified ledger snapshots; integer arithmetic; inclusive dates; explicit currency; deterministic ordering; owner authorization.
- Ask first: adding accounting classifications, statutory terminology, dependencies or changing ledger data.
- Never: mutate journals; hide imbalance; silently invent account categories; claim tax/compliance certification; export spreadsheet formulas from owner-controlled text.

## Success criteria

- P&L revenue minus expenses equals net profit/loss for the selected period.
- Balance sheet satisfies assets = liabilities + equity + current earnings, or explicitly reports the difference.
- General-ledger closing balances reconcile to the same through-date trial balance.
- Reversals inside the selected period offset originals; prior-period activity becomes opening balance.
- Authenticated UI provides period selection, all three reports and safe CSV download.
- Focused, foundation, full, lint, build and desktop tests pass.

## Open questions

- Cash flow requires an approved cash-account and activity-classification contract and will be a later slice.
- Comparative periods, budgets and management dimensions should follow pilot feedback rather than being inferred from account codes.
