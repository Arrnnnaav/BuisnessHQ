# Competitive research and product direction

Research date: 2026-10-11. Target: a general product sold to many small businesses. Baseline: the inspected BusinessOS source and UIBuilder state recorded in [PRODUCT_REVIEW_2026-10-11.md](PRODUCT_REVIEW_2026-10-11.md).

## Recommendation

Build **an ongoing website and growth service for businesses that already have a website**. BusinessOS manages business facts, connections, priorities, approvals and results. UIBuilder prepares the design/code changes that exceed BusinessOS's narrow website editing contract. Customers keep control of their website, accounts and publication decisions.

Suggested customer promise, after acceptance testing: “Keep your website accurate and healthy. See what changed, approve improvements, and track enquiries.”

The first sellable workflow is: connect site → verify business information → identify a useful issue → prepare a precise fix → review preview → approve publication → verify the served result → report outcomes. Extend it with a simple lead inbox and booking integration once delivery is reliable.

This is a positioning hypothesis, not proven demand or a unique invention. Existing approvals, local AI and SEO checks provide a starting point; our current hosted identity, persistence, operations and integration evidence are weaker than the intended commercial offer.

## Research boundaries

- Reviewed 21 commercial products and 17 GitHub projects across website building, business suites, local growth, automation, CRM and operational tooling. This is broad representative coverage, not every company or repository in existence.
- Product features below are advertised/documented capabilities from official sources. Plan restrictions, region availability and real quality were not established through paid account trials.
- Repository review covers public README/product descriptions and selected license files. Repositories were not cloned, installed, benchmarked or security-audited. A listed capability is not an integration already implemented here.
- Feature absence means missing or incomplete in our inspected projects; a planned manifest does not count as delivered. Existing staging functionality is called partial where commercial evidence is missing.
- Priorities, integration choices and differentiation are our analysis. Product pages do not establish that competitors lack our proposed combination.
- Sources were checked on this date. Recheck exact versions, feature entitlements and licensing before adoption. No price comparison is used to infer willingness to pay.

## 1. Commercial landscape

### Website creation and management

| Product and official source | Advertised capabilities relevant to us | Our missing or incomplete counterpart | Lesson |
|---|---|---|---|
| [Durable](https://durable.com/) | AI websites, CRM, bookings, payments, reviews, brand assets, SEO/GEO and business assistant | Customer site creation/editing, lead workflow, appointments, payments and ongoing provider-backed growth | Closest overlap with the broad BusinessOS vision; generic AI + website + SEO is already marketed |
| [Duda](https://www.duda.co/client-management) | Client content collection, inline feedback/previews, granular permissions, billing and reporting automation | Customer collaboration, delegated access, agency operating workflows | Website service operations matter as much as generation |
| [Wix Studio](https://www.wix.com/studio/business-solutions) | Commerce, bookings, events, memberships, multilingual sites, CRM, payments and multi-site roles | Most transactional website capabilities and customer-ready editing | Start with a bounded workflow and integrate business tools as needed |
| [Webflow CMS](https://webflow.com/feature/cms) | Visual CMS, publishing/hosting, localization, SEO/AEO, analytics and conversion testing | Visual content editing, CMS publication and conversion measurement | Owners expect repeatable edits after the first build |
| [10Web](https://10web.io/) | AI WordPress sites, chat-based editing, WooCommerce, domains, SSL, backups, staging and CDN | Managed hosting/maintenance, production WordPress delivery and commerce | Infrastructure is part of the product promise |
| [B12](https://www.b12.io/) | AI sites/apps, intake forms, contact management, email automation, contracts/eSignatures and expert help | Client intake and service-business commercial workflows | Assisted delivery can be a valid offer if support effort is bounded |
| [Lovable](https://lovable.dev/) and [GitHub sync docs](https://docs.lovable.dev/integrations/github) | Prompt-driven apps/websites and GitHub code synchronization | Customer-facing prompt/edit workflow and reliable connected deployment | Code ownership/export alone will not differentiate us |
| [Bolt](https://bolt.new/) | AI sites/apps with hosting, custom domains, analytics, databases and authentication | Integrated customer build-to-deploy environment | UIBuilder currently requires an operator; it is not this type of hosted builder |

### Business operations and customer conversion

| Product and official source | Advertised capabilities relevant to us | Our missing or incomplete counterpart | Lesson |
|---|---|---|---|
| [HighLevel](https://www.gohighlevel.com/) | CRM/pipelines, funnels/forms, consolidated messaging, workflow automation, calendars, voice/chat AI, proposals, invoices, reviews and reactivation | Complete lead-to-sale workflow and multichannel execution | A broad business operating system is a crowded category |
| [HubSpot](https://www.hubspot.com/products) | Marketing, sales, service, content/data tools, lead scoring, shared inbox, reporting, attribution and AI visibility | CRM, shared inbox, lifecycle automation and verified revenue evidence | Business context linked to AEO is also already marketed |
| [Zoho One](https://www.zoho.com/one/overview.html) | Integrated business apps, AI, cross-business dashboards/search, provisioning and custom integrations/apps | Shared operational data model, team administration and configurable cross-app workflows | A long app list requires deep integration and administration |
| [Odoo official repository](https://github.com/odoo/odoo/blob/19.0/README.md) | CRM, websites, commerce, warehouse, projects, billing/accounting, POS, HR and manufacturing | Transactional back-office modules | Connect established systems where customers already use them |
| [vcita](https://www.vcita.com/) | CRM, booking, billing/invoices, client portal, marketing and AI receptionist/lead management | Service-business booking-to-payment workflow | Useful for the service-business expansion path |
| [Shopify](https://www.shopify.com/) | Commerce platform for online/in-person selling and business growth | Storefront checkout, orders and retail operations | A catalog workbook is not an ecommerce platform |

### Growth, visibility and communication specialists

| Product and official source | Advertised capabilities relevant to us | Our missing or incomplete counterpart | Lesson |
|---|---|---|---|
| [Semrush](https://www.semrush.com/) | Keyword/competitor/backlink data, rank tracking, technical audits, AI visibility, local, content, social and reporting | Large external datasets and verified recurring search/AI measurements | Use customer-owned first-party evidence before buying broad competitive data |
| [Ahrefs](https://ahrefs.com/) | SEO datasets, AI visibility/content, technical website fixes and agent-led marketing workflows | Comparable data depth, deployed fixes and connected recurring execution | Audit-to-fix and AI agents are not sufficient uniqueness claims |
| [BrightLocal](https://www.brightlocal.com/) | Local rank/grid tracking, citations/listings, reputation, local AI visibility and APIs | Real Google Business/local presence workflow | Local business consistency is a useful extension after site maintenance |
| [Birdeye](https://birdeye.com/) | Reviews, listings, social, marketing automation, AI search, chat, reporting and multichannel operations | Multi-location growth, reputation and customer conversation operations | “AI coworker” is a common positioning label |
| [Podium](https://www.podium.com/) | Always-on lead response, qualification, bookings and customer reactivation | Customer-facing assistant, booking execution and after-hours coverage | Response-to-booking is a measurable business outcome |
| [Buffer](https://buffer.com/) | Content creation/repurposing, scheduling, community replies, insights and team approvals | Social publishing, performance ingestion and collaboration | Approvals and an AI assistant are established features |
| [Mailchimp](https://mailchimp.com/features/) | Email/SMS marketing, segments, forms, automation, A/B tests, reporting and integrations | Deliverable consent-aware campaigns and marketing lifecycle data | Use a delivery provider; our agent planning is not a messaging service |

## 2. Feature gaps against our actual projects

Legend: **Absent** = no working capability found; **Scaffold** = manifest/design/stub only; **Partial** = relevant code exists but does not deliver the whole customer outcome. **Foundation** is required for a shared hosted release; **First offer** completes website maintenance; **Next** follows pilot evidence; **Later** is optional expansion. Sources in the example column support competitor availability; our status comes from the local review.

### Customer operations and reliability

| ID | Capability we lack or need to complete | Our state | Market example/source | Build decision and why |
|---|---|---|---|---|
| F01 | Durable workspace persistence and concurrent writes | Partial: JSON; PostgreSQL migration incomplete | [Zoho](https://www.zoho.com/one/overview.html) integrated operations | Foundation: preserve tenant data and decisions under real load |
| F02 | Workspace invitations, membership and roles | Absent | [Wix](https://www.wix.com/studio/business-solutions) roles | Foundation: owner/staff access must be enforceable |
| F03 | Customer recovery, verified identities and revocable sessions | Partial | [Bolt](https://bolt.new/) authentication | Foundation: customers need recoverable, protected access |
| F04 | Commercial subscription lifecycle and entitlements | Partial operator metadata | [Duda](https://www.duda.co/client-management) billing | Foundation: verified checkout events and server enforcement |
| F05 | Usage limits and predictable AI/service spend | Partial | [Zoho](https://www.zoho.com/one/overview.html) administration | Foundation: meter usage and bound costs; not evidence of identical competitor metering |
| F06 | Durable background jobs, retries and recovery | Partial on-demand scheduler | [Activepieces](https://github.com/activepieces/activepieces) retries/versioned flows | Foundation: work must continue with the dashboard closed |
| F07 | Useful action notifications and digests | Partial UI settings | [Duda](https://www.duda.co/client-management) notifications | First offer: get approvals and connection failures seen |
| F08 | Hosted health alerts, backup and proven restore | Partial/incomplete utilities | [10Web](https://10web.io/) backups/staging | Foundation: establish recoverability before customer claims |
| F09 | Customer export, deletion and ownership handover | Partial | [Lovable GitHub](https://docs.lovable.dev/integrations/github) code access | Foundation: define complete data/account exit; code sync covers only part |
| F10 | Product support desk and diagnostics workflow | Partial operator/test lab | [Chatwoot](https://github.com/chatwoot/chatwoot) help desk | First offer: handle failures with safe metadata and escalation |
| F11 | Agency portfolio, delegated client access and service packaging | Absent | [Duda](https://www.duda.co/client-management) clients | Next: lower delivery cost after single-workspace support works |
| F12 | Customer collaboration, comments and revision requests | Partial approve/reject | [Duda](https://www.duda.co/client-management) inline comments | First offer: let an owner explain what a proposal should change |

### Website creation, editing and upkeep

| ID | Capability we lack or need to complete | Our state | Market example/source | Build decision and why |
|---|---|---|---|---|
| F13 | Fast business intake and content collection | Partial profile/brain | [Duda](https://www.duda.co/client-management) onboarding | First offer: collect real services, areas, prices and approved claims |
| F14 | Browser-based site generation and editing for customers | UIBuilder operator harness | [Durable](https://durable.com/) builder | Later: assisted creation first; hosted generation adds large operating scope |
| F15 | Safe visual editing of approved components | Absent | [Puck](https://github.com/puckeditor/puck) editor | Next: evaluate a restricted editor when owners need regular simple edits |
| F16 | Content collections, media management and editorial drafts | Partial SEO route data | [Webflow](https://webflow.com/feature/cms) CMS | Next: add through a CMS boundary when content volume requires it |
| F17 | One product flow for preview, publish and verified rollback | Partial Git flow; mocked acceptance | [10Web](https://10web.io/) staging | First offer: real host receipts and exact revision verification |
| F18 | Domain/TLS setup and connection health | Mostly manual | [Bolt](https://bolt.new/) domains/hosting | First offer: detect issues; integrate hosting rather than run a registrar |
| F19 | Broader existing-site connectors and import/handover | Partial Git + WordPress staging | [HubSpot WordPress](https://www.hubspot.com/products) integration | First offer: prove supported adapters; Next: expand by customer demand |
| F20 | Versioned UIBuilder improvement requests and returned artifacts | Manual handoff | [Lovable GitHub](https://docs.lovable.dev/integrations/github) sync | First offer: shared request identity, base SHA, preview and approval lineage |
| F21 | Ongoing performance/accessibility/regression checks | Partial website audits and UIBuilder gates | [Lighthouse](https://github.com/GoogleChrome/lighthouse) audit | First offer: persist comparable evidence and detect change regressions |
| F22 | Recurring uptime/broken-link/contact-form monitoring | Partial rules/scaffold | [Uptime Kuma](https://github.com/louislam/uptime-kuma) monitoring | First offer: detect lost leads and assign failures; test forms only on owned staging |
| F23 | Locale-specific sites, translation review and hreflang | Absent product workflow | [Wix](https://www.wix.com/studio/business-solutions) multilingual | Next if demanded: facts, currencies and claims must remain consistent |
| F24 | Landing-page conversion experiments and testing | Partial SEO experiments | [Webflow](https://webflow.com/feature/cms) CRO | Next: measured events and enough traffic before experiments |
| F25 | Industry-ready patterns and assisted setup recipes | Partial UIBuilder patterns | [B12](https://www.b12.io/) templates | First offer: a small set of validated service-business recipes |

### Search, local presence and outcomes

| ID | Capability we lack or need to complete | Our state | Market example/source | Build decision and why |
|---|---|---|---|---|
| F26 | Keyword discovery and competitive opportunity datasets | Partial opportunities; Competitors scaffold | [Semrush](https://www.semrush.com/) research | Next: integrate scoped data; do not build a web-scale index |
| F27 | Reliable rank history and local map grids | Absent | [BrightLocal](https://www.brightlocal.com/) tracking | Next: recurring regional evidence when local presence is in scope |
| F28 | Backlink discovery, monitoring and outreach workflow | Absent | [Ahrefs](https://ahrefs.com/) SEO data | Later: external data costs and specialist workflow |
| F29 | Repeatable AI-answer visibility/citation measurement | Partial AEO/GEO rules only | [Semrush](https://www.semrush.com/) AI visibility | Next: fixed prompts, locale, timestamp and repeated samples; no ranking guarantees |
| F30 | Google Business connection and accurate location data | Scaffold | [BrightLocal](https://www.brightlocal.com/) listings | Next: correct public business facts across site and profile |
| F31 | Directory/citation consistency and updates | Absent | [BrightLocal](https://www.brightlocal.com/) citations | Next via provider: bounded authoritative updates |
| F32 | Review requests, response drafts and reputation history | Scaffold | [Birdeye](https://birdeye.com/) reviews | Next: consent and owner approval; no manufactured reviews |
| F33 | Search Console + analytics + enquiry outcome dashboard | Partial Search Console/attribution | [HubSpot](https://www.hubspot.com/products) reporting | First offer: distinguish traffic, actual leads, unknown values and revenue |
| F34 | Scheduled digest showing shipped work and results | Absent customer delivery | [Duda](https://www.duda.co/client-management) reporting | First offer: make recurring value understandable |
| F35 | Content plan, editorial calendar and grounded publishing | Content scaffold | [Mailchimp](https://mailchimp.com/features/) content | Next: review real service expertise rather than generate volume |
| F36 | Brand assets, media rights and reusable campaign library | Partial UIBuilder resource rights | [Durable](https://durable.com/) brand tools | Next: customer assets and consent before generic generators |

### Leads, appointments, marketing and sales

| ID | Capability we lack or need to complete | Our state | Market example/source | Build decision and why |
|---|---|---|---|---|
| F37 | Owned intake forms → deduplicated lead inbox | Attribution logic; CRM scaffold | [B12](https://www.b12.io/) intake | Next, immediately after reliable site offer: connects improvements to enquiries |
| F38 | Simple sales stages, owner assignment and follow-up tasks | CRM scaffold; generic tasks | [HighLevel](https://www.gohighlevel.com/) pipelines | Next: small lead workflow; avoid a general CRM rebuild |
| F39 | Shared conversations with email/chat/WhatsApp history | Scaffold | [Chatwoot](https://github.com/chatwoot/chatwoot) inbox | Next via adapter if needed: preserve one contact identity |
| F40 | Bookings, calendar sync, reminders and rescheduling | Absent | [vcita](https://www.vcita.com/) scheduling | Next via provider: avoid implementing calendar conflict logic |
| F41 | Website chat assistant with human escalation | Internal Ask only | [HighLevel](https://www.gohighlevel.com/) conversation AI | Later: public claims and actions need separate evaluation/limits |
| F42 | Voice receptionist and missed-call workflows | Absent | [Podium](https://www.podium.com/) lead response | Later: depends on reliable contacts, calendar and regional delivery |
| F43 | Consent-aware email/SMS/WhatsApp campaigns | Scaffold | [Mailchimp](https://mailchimp.com/features/) campaigns | Next integration: delivery receipts, opt-out and consent state |
| F44 | Segments, lead scoring and lifecycle reactivation | Absent | [HubSpot](https://www.hubspot.com/products) scoring | Later: requires trustworthy engagement/customer data |
| F45 | Social calendar, publishing and comment handling | Social scaffold | [Buffer](https://buffer.com/) social | Next integration if pilots need it: rights, approval and actual receipts |
| F46 | Provider-backed paid ad creation/management | Preview planning; writes disabled | [HighLevel](https://www.gohighlevel.com/) ads | Later: correct adapters, account ownership, spend caps and real provider acceptance |
| F47 | Verified campaign conversion and revenue attribution | Partial staging attribution | [HubSpot](https://www.hubspot.com/products) attribution | Next: sales-source lineage, refunds/currency and explicit missing data |
| F48 | Quotations tied to real catalog prices/margins | Quotations scaffold; pricing staging | [HighLevel](https://www.gohighlevel.com/) proposals | Next if requested: approved prices and deterministic totals |
| F49 | Contracts and eSignatures | Absent | [B12](https://www.b12.io/) contracts | Later integration: signing evidence and document retention |
| F50 | Business customer invoices and payment links | Absent | [vcita](https://www.vcita.com/) billing | Next integration: distinct from BusinessOS subscription billing |

### Commerce, back office and ecosystems

| ID | Capability we lack or need to complete | Our state | Market example/source | Build decision and why |
|---|---|---|---|---|
| F51 | Storefront/cart/checkout and order tracking | Catalog only | [Shopify](https://www.shopify.com/) commerce | Later adapter: catalog editing does not manage orders |
| F52 | Stock/procurement/fulfilment/POS | Absent | [ERPNext](https://github.com/frappe/erpnext) operations | Later connector: do not rebuild inventory accounting |
| F53 | Accounting, tax and reconciliation | Absent | [Odoo](https://github.com/odoo/odoo/blob/19.0/README.md) accounting | Later connector: authoritative books stay in an accounting system |
| F54 | Project delivery, timesheets and customer portal | Projects scaffold; tasks partial | [ERPNext](https://github.com/frappe/erpnext) projects | Later unless assisted-service operations demand it |
| F55 | Events, memberships, courses and loyalty | Absent | [Wix](https://www.wix.com/studio/business-solutions) business tools | Later industry extensions: unrelated to the initial maintenance outcome |
| F56 | User-configurable automation builder and connector catalog | Declarative packages; no general builder | [Activepieces](https://github.com/activepieces/activepieces) flows | Later: predefined reviewed recipes first |
| F57 | Production API/webhook/connector lifecycle | Partial; ads webhook unavailable | [Mailchimp](https://mailchimp.com/features/) APIs | Foundation for selected adapters: signed events, replay controls and scoped credentials |
| F58 | Real customer-facing mobile operations | PWA shell; limited browser coverage | [vcita](https://www.vcita.com/) client portal | First offer: responsive approvals/onboarding; native app can wait |

F01/F03/F05/F09 describe necessary product engineering, not an independently tested feature checklist for the cited competitors. The list contains 58 gaps; it is a decision inventory, not a promise to build all 58.

## 3. GitHub projects: what to learn, reuse or connect

| Repository/source | Useful capability | Suggested use here | Scope/licensing and operating boundary |
|---|---|---|---|
| [frappe/erpnext](https://github.com/frappe/erpnext) | Accounting, orders/stock, projects and operational records | Future read/sync adapter for customers already using it | GPL-3.0 repository; separate ERP operating stack |
| [odoo/odoo](https://github.com/odoo/odoo) | Integrated CRM/site/commerce/back office | Customer-system adapter and data-model reference | [Community license](https://raw.githubusercontent.com/odoo/odoo/19.0/LICENSE) LGPLv3; verify exact modules/edition |
| [twentyhq/twenty](https://github.com/twentyhq/twenty) | Extensible CRM objects/views, workflows and agents | Evaluate customer CRM integration after a small owned lead inbox | [License](https://github.com/twentyhq/twenty/blob/main/LICENSE) includes AGPL and commercial sections; scope matters |
| [chatwoot/chatwoot](https://github.com/chatwoot/chatwoot) | Multichannel inbox, assignment, help center and support reports | First evaluate for our support operations; later customer inbox adapter | [License](https://github.com/chatwoot/chatwoot/blob/develop/LICENSE): MIT outside defined enterprise/third-party areas |
| [activepieces/activepieces](https://github.com/activepieces/activepieces) | Connector pieces, retries, versioned flows and human input | Evaluate bounded automation recipes after our durable workflow boundary | Community MIT, enterprise commercial; approval features already exist here |
| [n8n-io/n8n](https://github.com/n8n-io/n8n) | Visual automation, integrations and AI workflows | Customer-owned automation integration or behavior reference | [Sustainable Use License](https://github.com/n8n-io/n8n/blob/master/LICENSE.md) restricts use; commercial embedding/resale needs specific review |
| [puckeditor/puck](https://github.com/puckeditor/puck) | React component-based visual editor | Best first editor candidate for a restricted UIBuilder component set | MIT; provides an editor, not auth/hosting/customer delivery |
| [GrapesJS/grapesjs](https://github.com/GrapesJS/grapesjs) | HTML/template builder, blocks/assets/storage | Alternative for HTML/email editing if that need emerges | [Core license](https://raw.githubusercontent.com/GrapesJS/grapesjs/dev/packages/core/LICENSE) has three-clause BSD-style terms; commercial Studio SDK is a different offering |
| [payloadcms/payload](https://github.com/payloadcms/payload) | Next.js CMS/backend/admin | Optional UIBuilder site CMS for structured customer content | MIT repository; adds database, auth and update responsibilities |
| [stackblitz-labs/bolt.diy](https://github.com/stackblitz-labs/bolt.diy) | Browser AI development with selectable model providers | Study preview/diff/editor UX; avoid replacing the UIBuilder harness wholesale | MIT repository; validate runtime/service dependency terms separately |
| [mautic/mautic](https://github.com/mautic/mautic) | Marketing automation | Optional customer campaign connector, after consent/delivery model | [GPLv3](https://github.com/mautic/mautic/blob/7.x/LICENSE.txt); PHP stack and mail operation cost |
| [calcom/cal.diy](https://github.com/calcom/cal.diy) | Community scheduling | Learn scheduling patterns; prefer a supported booking service for production | Old `calcom/cal.com` URL redirects here. MIT; README recommends personal/non-production use and removes enterprise features |
| [plausible/analytics](https://github.com/plausible/analytics) | Privacy-oriented website analytics | Optional API integration for traffic/events and weekly reports | AGPLv3 CE; MIT tracker is separately scoped; operate or buy supported service |
| [umami-software/umami](https://github.com/umami-software/umami) | Traffic, campaigns, conversions and revenue analytics | Alternative analytics adapter; choose one first | MIT repository; establish event ownership/retention and tenant mapping |
| [louislam/uptime-kuma](https://github.com/louislam/uptime-kuma) | Self-hosted uptime monitoring | Evaluate as internal monitoring alongside our approval/task surfacing | MIT; use supported interfaces, do not assume a stable public REST API |
| [GoogleChrome/lighthouse](https://github.com/GoogleChrome/lighthouse) | Performance and web best-practice auditing | First integration candidate for UIBuilder/BusinessOS evidence artifacts | Apache-2.0; lab results do not replace field performance or accessibility review |
| [WordPress/wordpress-develop](https://github.com/WordPress/wordpress-develop) | CMS foundation and integration behavior | Follow native interfaces for the existing WordPress connector | Repository is a development mirror, not a turnkey hosted customer service |

Selection order: **Lighthouse evidence → one analytics adapter → support tooling → one booking adapter → restricted Puck evaluation**. Keep exact approval, verified business facts and publication control in BusinessOS. Other systems return evidence or perform specifically approved actions through tenant-scoped adapters.

Licenses above are observations from public sources, not clearance for our eventual distribution. An API boundary does not by itself establish permission to embed or resell a product. Pin the selected release, examine its exact feature/dependency scope, confirm terms and maintenance/security evidence, and run a small isolated integration evaluation before adoption. No listed dependency was added by this research.

## 4. What to build, where and why

The delivery phases are dependency order, not calendar estimates. Actual estimates need a persistence/auth design, deployment target and pilot feedback.

| Order | Deliverable | Why customers/business need it | Code/project ownership | Acceptance evidence |
|---|---|---|---|---|
| 1 | Recoverable workspace with isolated persistent data, roles and protected identity | Trust, staff access and preserved business data | BusinessOS `core/storage`, auth, tenant stores and operator | Real DB isolation/concurrency tests, recovery and clean restore |
| 2 | Durable jobs, signed provider events, quotas and customer support | Reliable ongoing service with bounded delivery cost | BusinessOS scheduler/runtime/integrations; deployment operations | Jobs survive restart, retries are idempotent, tenant/account ownership enforced |
| 3 | Guided first site connection and useful first audit | Owners reach a concrete outcome quickly | BusinessOS profile/brain/connections/SEO/Home; UIBuilder site config | Named site with real domain, passing manifest and verified facts |
| 4 | Complete preview → separate publish approval → served verification → revert | Site changes are reviewable and recoverable | Existing Git connector/site-fix/Needs You; host integration | Real staging deployment and revert at pinned revisions, failure cases visible |
| 5 | One website improvement request flow linking UIBuilder artifacts | Extend beyond metadata into useful UX/layout fixes | BusinessOS workflow/task UI; UIBuilder handoff/stage artifacts | Request id, base SHA, owned branch, artifact hashes, approved preview and completion receipt |
| 6 | Scheduled website health and weekly work/results report | Gives the recurring subscription visible value | Website auditor/scheduler/tasks; Lighthouse + one analytics adapter | Repeatable checks, resolved/unresolved issues, actual leads and explicit missing metrics |
| 7 | Subscription checkout, entitlement enforcement and clean cancellation/export | Customers can buy, retain and leave | BusinessOS operator/plans, billing adapter and data export | Sandbox renewals/failures/out-of-order events/cancellation; server-enforced access |
| 8 | Lead intake/inbox with owner assignment and booking integration | Connects website value to enquiries and appointments | Extend attribution ids/tasks; new bounded intake connector; provider calendar | Consent, deduplication, ownership, source attribution and confirmed appointment receipts |
| 9 | Business fact change review across supported destinations | Prevents stale services, hours and prices across channels | Company Brain/catalog → proposed site changes; later Google Business adapter | Changed fact shows source, affected destinations, exact diffs and partial-failure recovery |
| 10 | Customer feedback and constrained visual editing | Owners request/refine common updates without developer round trips | Needs You revision UX; UIBuilder approved React components; evaluate Puck | Allowed fields/components only; no bypass of content validation/publish approval |
| 11 | Local presence/review workflows and grounded content | Adds adjacent recurring value when site workflow retains customers | Implement selected Google Business/Reviews/Content scaffolds | Provider tests, verified facts, owner-approved outputs and measurement |
| 12 | Agency portfolio and industry recipes | Reduces onboarding/support cost across customers | Operator/roles; UIBuilder recipes and service-business configuration | Client isolation, delegated approvals and measured delivery cost per site |

Detailed foundational backlog remains in [SHIP_PLAN.md](../SHIP_PLAN.md). Promote F37 lead intake ahead of broad SEO datasets if interviews show missed enquiries are the main buying reason. A general architecture can support many industries while the first sales message targets a specific, repeatable need.

### Connecting UIBuilder without creating a second control plane

```mermaid
flowchart TD
  Facts[BusinessOS verified business facts] --> Issue[Website issue or owner request]
  Issue --> Scope{Supported narrow change?}
  Scope -->|Yes| Fix[Existing site fix proposal]
  Scope -->|Layout / UX / code| Build[UIBuilder scoped request and stage gates]
  Build --> Artifact[Owned branch, diff, preview and checks]
  Fix --> Review[BusinessOS owner review]
  Artifact --> Review
  Review --> Publish[Separate publication approval]
  Publish --> Verify[Host receipt and served-page verification]
  Verify --> Results[Health, enquiries and weekly report]
  Results --> Issue
```

This diagram describes the intended connected workflow. The current integration is a manual handoff plus an existing Git website connector; automatic dispatch and artifact-return APIs are not built. See [UIBUILDER_INTEGRATION.md](../UIBUILDER_INTEGRATION.md) for the present boundary and a reusable improvement brief.

First automate request/artifact tracking; retain operator-led UIBuilder execution until bounded jobs, isolation and approvals are proven. Website owner credentials stay in BusinessOS's scoped connection system. UIBuilder receives only approved business context and temporary site-scoped access. A stale base SHA or changed fact invalidates the associated proposal approval.

### Features to defer

Defer a full ERP/accounting suite, full CRM, native desktop/mobile packaging, arbitrary automation marketplace, voice receptionist, broad ecommerce platform and autonomous ad spending. These need new trust boundaries and substantial provider/operational work. Integrate existing customer systems once the recurring site outcome works.

Defer a web-scale keyword/backlink dataset and generic logo/content generators. We can evaluate licensed data and existing customer assets. Their existence in competitors is not sufficient evidence that building them improves our product.

## 5. Where we can stand out

| Positioning candidate | What our code already supports | What must be built/proved | Customer demonstration | Competitive reality |
|---|---|---|---|---|
| Maintain the site the customer already owns | Git/WordPress staging connectors and manifest boundaries | Real host acceptance, supported adapter coverage and handover | Connect an existing site without a forced rebuild; perform and reverse a useful change | Lovable has GitHub sync; other tools support external sites too. Ownership is useful, not exclusive |
| Keep public claims tied to verified business facts | Company Brain provenance/conflicts; catalog | Fact impact map, claim validation and reviewed propagation | Change opening hours/service/price once; review each affected supported destination | HubSpot markets CRM-grounded AEO; differentiate by demonstrated precise source/diff lineage |
| Make every consequential change understandable | Workflow previews, separate Git publication approval, audit | Concurrency-safe decisions, scoped permissions and reliable receipts | Show issue → business source → exact change → approval → deployed revision → verification → revert | Duda/Buffer/Activepieces already have approvals; complete website evidence is the target |
| Combine technical and business evidence in one useful weekly report | SEO/audit/experiment/attribution slices | Real analytics/lead connections and recurring worker | Report what shipped, what failed, what needs attention and actual enquiries with source links | SEO reporting and agent execution exist elsewhere; clarity and reliability need user proof |
| Offer meaningful privacy and deployment choices | Local Ollama, JSON/local runtime and encrypted vault | Every agent obeys tenant policy; hosted/on-prem support and recovery | A sensitive business sees exactly which data leaves its environment and can use a verified local route | Self-hosting and model choice exist in several reviewed repositories |
| Provide assisted improvements without developer coordination | UIBuilder resources/gates; BusinessOS tasks/approvals | Connected requests, revision feedback and bounded delivery recipes | Owner requests a useful page/form fix, reviews preview, receives a verified result | B12 and agencies offer assistance; compete on turnaround, evidence and support cost |

Our strongest initial combination is **customer-owned website + verified business facts + clear publication control + ongoing measurement**. This is our assessment of fit with the code, not a claim that no competitor offers it. Aim for dependable delivery of a small set of meaningful changes across supported sites.

The defensible advantage would develop from customer-specific verified context, adapter reliability, reusable industry recipes, consented outcome evidence and efficient support operations. A plugin count, prompt library, “AI employee” label, AEO/GEO checklist or generic assistant can be copied and is already common.

### How to validate the position

1. Recruit a small consented pilot cohort of businesses with existing supported sites and a recurring accuracy/maintenance problem. Keep the product architecture general; make the initial outreach concrete.
2. Compare their current workflow, actual recurring cost, time lost and most painful failure. Ask whether they would connect their own site and approve ongoing changes.
3. Deliver one high-value improvement per pilot, including before/after evidence and a reversible publication. Record time, manual interventions and support cost.
4. Test whether customers understand the issue/diff, feel in control and return for another change. Do not substitute audit scores for customer benefit.
5. Evaluate renewal intent with a concrete paid offer based on measured operating costs. Separate setup, recurring monitoring and assisted-change scope; no unsupported unlimited promise.
6. Compare the same outcome with the customer's existing tool/service. Measure time to connection, time to useful verified change, publication failure rate, support effort, recurring usage, enquiry quality and renewal.

Pricing hypotheses and success thresholds must be chosen before the pilot; this research does not establish a price or guarantee rankings/revenue. Reassess the positioning if customers primarily need faster lead response rather than website upkeep.

## 6. Product packages to validate

| Proposed offer | Bounded deliverables | Preconditions |
|---|---|---|
| Website Care | Supported site connection, periodic health checks, priorities, approved maintenance changes, verified history and weekly digest | Foundations, real staging publish/revert, monitoring and support acceptance |
| Growth Follow-through | Website Care plus first-party analytics, intake/lead inbox, booking adapter and reviewed local presence/content | Lead/calendar provider evidence, consent-aware communication and usable outcomes |
| Assisted Website Improvement | Scoped new page, layout/accessibility/performance/form improvement through UIBuilder with preview and separate publication | Connected artifact tracking, explicit scope and owner gates; no arbitrary unlimited rebuild |
| Agency Operations, later | Several client sites, scoped team access, shared delivery recipes and client reporting | Multi-workspace access design, proven service margin and delivery operations |

These are proposed offers, not currently purchasable product editions. The first customer release should truthfully expose the supported workflows and keep planned apps out of its sales promise.
