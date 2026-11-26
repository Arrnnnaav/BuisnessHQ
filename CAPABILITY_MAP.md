# Capability map: complete small-business operating system

**Approved:** 26 November 2026

**Objective:** extend the dependable local-first BusinessOS desktop into a complete operating system for small service and retail businesses without weakening owner control, financial integrity, privacy, backup/restore or offline operation.

| Module id | Responsibility | Depends on |
| --- | --- | --- |
| `financial-core` | Chart of accounts, immutable double-entry journal, fiscal periods, functional currency, balances and audit integrity | Existing owner/auth/storage foundation |
| `quote-to-cash` | Accepted quote to invoice, partial/full payment, overdue follow-up and credit note | `financial-core`, CRM, quotations |
| `expenses-payables` | Suppliers, bills, expenses, attachments and accounts payable | `financial-core` |
| `bank-reconciliation` | Imported bank statements, matching and reconciliation receipts | `financial-core`, `quote-to-cash`, `expenses-payables` |
| `financial-reports` | Trial balance, general ledger, profit and loss, balance sheet, cash flow and aging | Finance modules |
| `pos-retail` | Cart, discounts, tax lines, receipts, cash/external-payment checkout, refunds and shifts | `financial-core`, catalog |
| `inventory` | Stock movements, purchases, adjustments, returns, reorder levels and cost of goods sold | Catalog, `pos-retail`, `financial-core` |
| `job-operations` | Quote to job, checklists, time, materials, expenses and job profitability | CRM, projects, catalog, `financial-core` |
| `recurring-work` | Recurring appointments, jobs, tasks and invoices with idempotent generation | Jobs, invoices, scheduler |
| `contracts-client-access` | Contracts, acceptance receipts, customer quote/invoice/job portal and files | Hosted identity, quote-to-cash, jobs |
| `communications` | Email, SMS and WhatsApp reminders, calendar sync and customer conversation history | CRM, provider connections, approvals |
| `social-publishing` | Network-specific drafts, media, scheduling, exact approval, publishing and reconciliation | Content, connections, scheduler, approvals |
| `reputation` | Review requests, response drafts, approval and provider history | Communications, social/provider connections |
| `team-mobile-sync` | Roles, permissions, mobile access and transactional multi-device synchronization | Hosted identity/storage |
| `business-insights` | Pipeline, conversion, cash, profit, job, POS, inventory and campaign dashboards | Operational modules |

## Dependency order

1. `financial-core`
2. `quote-to-cash`
3. `expenses-payables` and `financial-reports`
4. `pos-retail`, then `inventory`
5. `job-operations`, then `recurring-work`
6. `contracts-client-access`, `communications` and `reputation`
7. `social-publishing`
8. `team-mobile-sync`
9. consolidated `business-insights`

## Approved initiative defaults

- The desktop remains useful offline and local-first; hosted capabilities are optional companions.
- Accounting is jurisdiction-neutral. BusinessOS does not claim statutory tax filing, payroll or bank-custody compliance without a later country/provider specification.
- Accounting amounts use integer minor units; floating-point values never enter the ledger.
- Posted accounting entries are immutable. Corrections use linked reversing entries.
- POS initially records cash or an external payment reference and never stores card numbers or authentication data.
- External provider effects are opt-in, exact-content approved, idempotent and reconciled after uncertain outcomes.
- Initial social providers are Facebook Pages, Instagram Business, LinkedIn Pages and Google Business Profile.
- Provider content and model output are untrusted inputs and cannot bypass validation or owner policy.

Each module receives its own approved `SPEC-<module-id>.md`, implementation plan and acceptance evidence before downstream modules rely on it.
