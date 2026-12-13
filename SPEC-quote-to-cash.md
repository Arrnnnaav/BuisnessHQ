# Specification: quote to cash

**Status:** approved by owner on 26 November 2026

**Prepared:** 26 November 2026

**Depends on:** approved `financial-core`, CRM contacts and approved quotations

## Objective

Turn a reviewed, accepted quote into a durable customer invoice, record partial or full settlement without storing payment credentials, correct issued invoices with credit notes, surface overdue receivables and provide a printable owner/customer record. Every financial effect posts exactly once to the existing immutable ledger.

## Approved product boundaries to confirm

- Local-first and owner-scoped. Customer-facing delivery remains download/print until a hosted portal or email provider is separately approved.
- One functional currency per ledger. An invoice must match the quote and ledger currency.
- Jurisdiction-neutral. BusinessOS records explicit line amounts and optional owner-supplied tax labels/amounts; it does not calculate, file or certify tax.
- Payments record cash, bank or an external provider reference. Card numbers, bank credentials, CVV, authentication data and provider secrets are never accepted.
- Issued invoices, recorded payments and issued credit notes are immutable. Corrections create linked records and ledger reversals; draft invoices may be replaced before issue.
- Printable HTML is the initial portable output. A native PDF generator is not required for the first slice.

## Domain model

### Receivables settings

Each owner maps three active ledger accounts: accounts receivable, sales revenue and default settlement/cash. Mappings use account IDs, not assumed account codes. Settings are validated again at every posting and cannot reference another owner.

### Invoice

An invoice contains an immutable owner/customer snapshot, source quote ID and approved quote hash when applicable, unique number, issue and due dates, functional currency, line descriptions and exact integer minor-unit totals. States are `issued`, `partially_paid`, `paid`, `credited` and `voided_by_full_credit`. An issued invoice is never deleted or edited.

Number format is `INV-YYYY-NNNNNN`, with a persisted owner/year counter. Numbers are unique and monotonically allocated inside the serialized store. A failed persistence does not consume a number; an issued number is never reused.

### Payment

A payment has its own ID, invoice ID, accounting date, amount, method (`cash`, `bank`, `external`), bounded external reference and idempotency key. Total non-reversed payments cannot exceed the invoice outstanding amount. Recording a payment updates derived invoice status and posts one linked journal.

### Credit note

A credit note has a unique `CN-YYYY-NNNNNN` number, invoice ID, date, reason, exact amount and idempotency key. Total live credits cannot exceed the invoice amount less prior credits. A credit note posts one linked journal. A mistaken credit note is corrected by a linked reversal, never mutation.

## Ledger contracts

| Event | Debit | Credit |
| --- | --- | --- |
| Invoice issue | Accounts receivable | Sales revenue |
| Payment received | Configured settlement account | Accounts receivable |
| Credit note issued | Sales revenue | Accounts receivable |
| Reversal | Exact opposite of the linked original journal | Exact opposite of the linked original journal |

Every source record stores its ledger journal ID and deterministic idempotency key. The business record and ledger currently use separate local JSON files, so the first adapter uses a durable pending-post state: persist intent, post idempotently, then persist the receipt. Startup reconciles pending intent before accepting more work. It must never report an invoice/payment as fully committed without a recoverable posting intent.

## Interfaces

Initial store operations:

```js
await receivables.load();
await receivables.configure(ownerId, accountMappings);
await receivables.issueFromQuote(ownerId, quoteSnapshot, input);
await receivables.recordPayment(ownerId, invoiceId, input);
await receivables.issueCredit(ownerId, invoiceId, input);
receivables.listInvoices(ownerId, filters);
receivables.getInvoice(ownerId, invoiceId);
receivables.aging(ownerId, { asOf });
await receivables.reconcilePending(ownerId);
```

Authenticated API and UI follow after the store contract passes. Lists are bounded and cursor-paginated. Cross-owner records return not found or an empty list rather than revealing existence.

## Owner workflow

1. Map receivable, revenue and settlement accounts once.
2. Open an accepted quote and review customer, seller, lines, total, issue date and due date.
3. Issue exactly one invoice from that approved quote.
4. Print or download the invoice and record delivery outside BusinessOS until communications are enabled.
5. Record one or more settlements and see the remaining amount.
6. Issue a partial/full credit note for a correction or refund obligation.
7. Review overdue invoices and create one idempotent follow-up task per overdue cycle.

## Failure and recovery behavior

| Failure | Required behavior |
| --- | --- |
| Duplicate quote conversion | Return the existing invoice; never allocate or post a second one. |
| Reused idempotency key with different content | Conflict without changing either store. |
| Crash between business save and ledger receipt | Startup reconciliation posts or finds the exact idempotent journal and completes the receipt. |
| Ledger/posting refusal | Keep a visible pending/failed intent; invoice cannot be presented as fully issued. |
| Payment exceeds outstanding | Reject before persistence or posting. |
| Locked accounting date | Reject before creating the financial record. |
| Inactive/missing mapped account | Block and explain which mapping must be repaired. |
| Corrupt state | Fail closed and preserve the original file. |
| Print interruption | Leave financial state unchanged; printing is a read-only projection. |

## Security and privacy

- Authenticate every API and derive owner ID only from the session.
- Bound all strings, list sizes, dates and integer amounts at the server boundary and store boundary.
- Store only necessary customer/seller invoice snapshots and external payment references.
- Audit configuration, invoice issue, payment, credit, reconciliation and print/export actions without logging private notes or credentials.
- Keep provider delivery, automatic charging, tax filing and autonomous AI posting outside this module.

## Testing and acceptance

- Store tests: numbering, one quote/one invoice, partial/full payments, overpayment refusal, credits, derived status, aging, restart, concurrency, persistence failure and tenant isolation.
- Ledger integration: exact journals, locked periods, inactive mappings, idempotent reconciliation and crash-window recovery.
- API tests: authentication, pagination, boundary validation, ownership and stable conflict/error behavior.
- UI/print tests: setup, quote conversion, invoice detail, payment/credit flow, overdue list, print layout, keyboard/mobile behavior and immutable issued fields.
- Recovery/export: invoices and posting receipts survive encrypted backup/restore and appear in owner export.
- Project gates: focused tests, `npm test`, `npm run test:desktop`, `npm run lint`, `npm run build`, packaged verification and clean-machine acceptance for the promoted artifact.

## Success criteria

- One accepted quote produces one numbered invoice and one balanced receivable journal, even after retry or restart.
- Partial payments reduce outstanding exactly; full settlement produces `paid`; overpayment is impossible.
- Credit notes reduce receivable and revenue without editing an issued invoice.
- Aging totals equal invoice outstanding totals for the same date and owner.
- Every financial record links to a verified ledger journal and can be recovered after an interrupted commit.
- The owner can issue, print, settle, credit and review invoices without developer intervention or any claim that BusinessOS processed a card or filed tax.
