# BusinessOS owner dashboard research

Reviewed 2026-10-17. Sources below are current official product/help pages. They establish documented dashboard patterns, not access to private customer accounts or proof of every subscription tier. UIBuilder Brain preference: an intentional, high-craft screen without generic metric decoration. BusinessOS Home serves a nontechnical owner who needs an honest answer to **what changed, why, and what needs me**.

## India-based products

| Product | Documented dashboard pattern | What BusinessOS should take from it |
|---|---|---|
| [Zoho CRM](https://www.zoho.com/crm/kpi.html), [comparator](https://www.zoho.com/crm/comparator.html) | KPI widgets and earlier-period comparisons make direction visible; charts can open underlying records. | Show a dated current/prior comparison and label both the value and direction. |
| [Freshsales](https://crmsupport.freshworks.com/support/solutions/articles/50000009799-what-is-sales-essentials-dashboard-) | Sales Essentials gives an initial summary then separate deals, contacts, activities and revenue views. Its documented report widgets include trend and source breakdowns. | Put a small owner summary on Home and leave deep CRM analysis in CRM. |
| [Kylas](https://kylas.io/kylas-sales-crm), [dashlets](https://support.kylas.io/portal/en/kb/articles/what-are-different-dashlets-available-in-kylas-crm) | Sales dashboard, goals versus achievement, forecast and configurable reports. | Make chart areas link to the records behind them; do not add a forecast until the pipeline can support one. |
| [LeadSquared](https://help.leadsquared.com/siera-sales-user-dashboard/), [custom dashboard](https://help.leadsquared.com/how-to-create-a-custom-dashboard-in-leadsquared/) | Sales user view combines lead/task/activity metrics with date controls and drilldown; custom dashlets can be reordered. | Keep work and performance on the same screen with one explicit time window. |
| [Vyapar](https://vyaparapp.in/business-management-software) | An owner-oriented overview emphasizes finance, dues and stock. | BusinessOS can use owner language and prioritize follow-ups, while leaving finance blank until it has reliable transaction data. |

## Products outside India

| Product | Documented dashboard pattern | What BusinessOS should take from it |
|---|---|---|
| [Shopify Analytics](https://help.shopify.com/en/manual/reports-and-analytics/shopify-reports/overview-dashboard/using-the-overview-dashboard) | A date and comparison control governs metric cards, charts and report links. | State the period and prior baseline next to a change number. |
| [Semrush Local](https://www.semrush.com/kb/1472-local-dashboard) | Growth progress and local activity sit beside prioritized growth actions. | Place leads trend near the review and follow-up queues. |
| [Birdeye](https://birdeye.com/insights-ai/) | Explains changes in plain language and turns them into prioritized actions. | Make the interpretation readable without requiring chart expertise. |
| [HubSpot](https://www.hubspot.com/products/reporting-dashboards) | Cross-functional dashboard, filters, permissions and multiple visualizations. | Avoid merging sources into one score before BusinessOS has complete, comparable data. |
| [Pipedrive](https://www.pipedrive.com/en/features/insights-and-reports) | KPI reports, dashboards, goals and drilldown across sales activity. | Keep the top screen concise and route detail to CRM. |

## The resulting first view

1. One explicit current/prior seven-day comparison. Leads added and tasks completed can have a delta; approval backlog and overdue follow-ups are current counts and must not pretend to have a historical comparison.
2. One dominant seven-day lead chart with the equivalent previous weekdays for context. A second, smaller bar breakdown shows owner-entered lead sources. The next scan target is the approval and task queue.
3. Every metric links to the existing route that holds its records. The Home chart is a summary, not an analytics authoring tool.
4. Setup and no-data states explain exactly what enables a chart. Sample numbers belong only in a clearly marked HTML review, never a real tenant dashboard.
5. Color indicates meaning only alongside words and numbers. An increase in new leads or completed tasks is different from an increase in overdue work.

## Data contract and limits

| View | Source in this repository | Honest label / limit |
|---|---|---|
| Leads added and daily bars | Tenant-scoped CRM `GET /api/customer-work/leads`, `createdAt` | Records **added to BusinessOS**. CSV imports count on import day, not the prospect's original enquiry date. |
| Lead sources | Same records, `source` | Owner-entered labels; not verified campaign attribution. |
| Follow-ups overdue | Open CRM leads, `dueAt` | Current record count, not a period delta. |
| Tasks completed | Tenant-scoped `GET /api/tasks`, `completedAt` | Seven-day count from retained tasks; deleted tasks are absent. |
| Needs review | `GET /api/state`, awaiting-approval workflows | Current queue size, no trend inferred. |
| SEO / AI visibility | `seoAudits`, Search Console snapshots and owner-recorded samples | Keep out of a universal score until equivalent windows, provenance and verified provider connections exist. |
| Revenue / ROAS / GBP engagement | No complete verified time series in Home | Do not show a revenue, rank, review or engagement trend yet. |

`/api/state.metrics` currently contains shared demo seed values. It is **not tenant analytics** and must never populate these cards. CRM is optional; its records endpoint refuses access until the app is enabled. The implemented Home view fetches only tenant-scoped sources and shows a setup state otherwise.

## Next measured expansion

After live customer acceptance, add a persisted metrics contract per source: unit, event time, attribution scope, data freshness, verified status and comparable prior window. Search Console should import date-granular rows before a daily clicks trend; GBP performance should use official definitions (for example, [Google's call metric counts call-button clicks](https://support.google.com/business/answer/9918094?hl=en-en), not completed calls). Only then add cross-channel growth cards or owner goals.
