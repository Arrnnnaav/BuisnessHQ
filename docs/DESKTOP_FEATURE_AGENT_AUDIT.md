# BusinessOS desktop feature and agent audit

**Audited:** 26 November 2026

**Target:** dependable private/local use on another Windows laptop

**Candidate:** `release/desktop-0.1-candidate`

## Verdict

The current candidate is a useful, local-first small-business workspace and is ready for a controlled private laptop handoff. The exact portable executable has passed first-run setup, business-profile save, task creation, CRM and quotation installation, research-backed prospect creation, quotation creation, clean shutdown, relaunch, sign-in and record persistence in an isolated Windows profile.

This is not an unrestricted public-production release. The executables are unsigned, the exact artifact still needs a human acceptance pass on the recipient laptop, sync is experimental, and provider-backed or public-web features require separate accounts or hosting. Planned and preview features must not be sold as finished automation.

## What the local desktop reliably provides

| Owner outcome | Status | Evidence and boundary |
| --- | --- | --- |
| Create a protected local workspace | Ready for local handoff | Password login, bounded attempts, durable sessions, recovery codes and restart tests. No hosted identity or email verification. |
| Set up the business | Ready | Business profile, time zone, currency, service areas and seven starter packs. |
| Track work | Ready | Durable tasks with dates and status; records survive restart. |
| Manage customers and leads | Ready | Contacts, leads, activities, follow-ups, appointments and JSON/CSV export. Public intake and inbound webhooks need a hosted HTTPS companion. |
| Find and review prospects | Ready with reviewed sources | Manual research entry, Agent Reach connector, and bounded imports for Maps, First Customer Finder, Lead Signal Scout and YC Outreach. The owner reviews every source; no outreach is sent automatically. |
| Create quotes | Ready for drafts | Line items, exact approval receipt, printable export and owner-recorded acceptance/decline. No tax engine, e-signature, invoice or payment collection. |
| Track customer projects | Ready | Manual project, status, contact and due-date tracking. No team collaboration or calendar provider sync. |
| Manage products/services | Pilot-ready | Catalog grid, CSV/XLSX import review and export. The owner must verify imported data. |
| Get pricing recommendations | Pilot-ready | Internal recommendations grounded in the catalog. Prices are never applied automatically. |
| Back up and recover | Ready for local handoff | Encrypted stopped-writer backup/restore, recovery and retained pre-restore workspace tests. The owner must keep the password and backup separately. |
| Inspect activity and approvals | Ready | Owner-scoped audit/event history, integrity checks and a Needs You approval queue. |
| Use AI chat | Optional | Works with a configured local model or owner-funded provider key. The app remains useful without AI. Provider availability and answer quality are not guaranteed. |
| Move between devices | Experimental; not release-ready | Task/customer packet workflows have isolated tests, but full workspace sync and physical two-laptop acceptance are incomplete. Keep sync off for this handoff. |

## App catalog: what is real and what is not

The repository contains 19 app manifests. Nine are customer-installable, one is an internal adapter, and nine are visible planned concepts. An app manifest is not evidence of a working feature.

| App | Declared stage | Desktop use now |
| --- | --- | --- |
| Catalog | Pilot | Local catalog and reviewed spreadsheet import/export. |
| CRM | Pilot | Local contacts, leads, appointments, activities and research. Hosted-only intake/webhooks stay unavailable locally. |
| Google Business Profile | Pilot | Code and guarded workflows exist; useful only with an approved owner Google account and live provider acceptance. |
| Meta Ads Team | Preview | Planning and reporting only. No campaign writes or autonomous spend. |
| OpenAI Ads | Preview | Read-only account/campaign preview with a separate advertiser key. Provider acceptance, reports and writes remain incomplete. |
| Pricing | Pilot | Local recommendation workflow; owner applies changes manually. |
| Projects | Pilot | Local project tracking. |
| Quotations | Pilot | Draft, approve and export quotes; no invoicing/payment. |
| SEO | Pilot | Local audits and proposals. Publishing requires a separately configured staging/repository workflow and exact approval. |
| Pricing Agent | Internal | Adapter behind Pricing; intentionally not a separate customer app. |
| Analytics | Planned | Manifest only. |
| Campaigns | Planned | Manifest only. |
| Competitors | Planned | Manifest only. |
| Content | Planned | Manifest only. |
| Email | Planned | Manifest only; CRM contains only a narrow optional Resend path. |
| Reviews | Planned | Manifest only. |
| Social | Planned | Manifest only. |
| Website | Planned | Manifest only. |
| WhatsApp | Planned | Manifest only; CRM contains only a narrow optional Cloud API inbox/reply path. |

## Agent inventory and truth boundary

### First-party packages

The marketplace seeds eight reviewed building blocks:

- Agents: `email-operations`, `seo-growth`, `meta-ads-team`.
- Skills: `email-curation`, `seo-opportunity-review`, `meta-ads-strategy`, `meta-ads-safety`.
- Connector contract: `email-connector` with explicit approval for `email.send`.

`seo-growth` and `meta-ads-team` become installable only when their required app is enabled. The email packages remain unavailable because the Email app is planned. Installing a package registers a bounded capability; it does not create an always-running autonomous worker.

### Specialist teams

- Meta Ads defines an orchestrator plus Strategist, Copywriter, Creative, Media Buyer, Optimizer, Analyst and Account Manager. It can read evidence and create proposals; it cannot write campaigns, change budgets without approval or delete history.
- OpenAI Ads defines equivalent seven-role contracts. The customer-facing release boundary is still a read-only preview.
- Pricing uses an internal Python recommendation adapter and owner approval; it is not an independent autonomous employee.
- The generic agent planner validates a capability graph and places a proposal in Needs You. Approval records the decision, but the current generic planner does not execute the plan.

### Research tools

Agent Reach is the only live search connector in the research form. Google Maps Scraper Kit, First Customer Finder, Lead Signal Scout and YC Outreach are reviewed file-import sources. BusinessOS validates bounded schemas and keeps provenance, but it does not bundle those repositories, certify their claims or send outreach. See [research source compatibility](RESEARCH_SOURCE_COMPATIBILITY.md).

## Exact portable-artifact coverage

`npm run test:desktop:portable` now launches `dist-desktop/BusinessOS Portable 0.1.0.exe` itself and checks:

1. first-run workspace creation;
2. business profile, currency and time-zone persistence;
3. task creation;
4. CRM and quotation installation through the marketplace;
5. reviewed prospect creation;
6. linked quotation creation;
7. clean app shutdown;
8. relaunch and password sign-in; and
9. task, prospect and quotation persistence.

The broader packaged-shell suite separately covers recovery codes, encrypted backup/restore, quote approval, audit integrity and external-write reset. Provider integrations are covered with local fakes unless a live acceptance receipt is explicitly recorded.

## Remaining work, in order

### P0 — required before handing the file to another owner

- [ ] Copy the portable executable and `START_HERE.md` to a separate Windows 11 laptop using the hashes in `desktop-build.json`.
- [ ] Run the human checklist in `DESKTOP_ACCEPTANCE.md` with synthetic data and retain the receipt for the exact hash.
- [ ] Confirm launch, workspace creation, restart/sign-in, a prospect-to-quote journey, backup creation and restore on that laptop.
- [ ] Confirm Windows security warnings are explained because the private build is unsigned; do not describe it as a trusted public installer.
- [ ] Give the owner a support contact and a safe location for their encrypted backup and recovery code.

### P1 — required for a wider paid/public release

- [ ] Obtain a trusted Windows code-signing certificate and sign both artifacts.
- [ ] Run hosted CI from the reviewed commit and retain build/test provenance.
- [ ] Test install, upgrade, uninstall-with-data-retention and restore on clean supported Windows machines.
- [ ] Define support, privacy, licensing, update and rollback policies.
- [ ] Run a small-business pilot and fix observed usability/data-recovery defects before broad distribution.

### P2 — separate products or optional expansions

- [ ] Complete full-workspace two-device sync and physical two-laptop conflict/recovery tests before enabling sync by default.
- [ ] Build a hosted companion only if public booking, website intake or inbound provider webhooks are part of the offer.
- [ ] Promote a provider integration only after live account, revocation, outage, rate-limit and billing acceptance.
- [ ] Add invoicing/payments only after tax, numbering, refund, export and accounting requirements are chosen for a target market.
- [ ] Build one planned app only when a pilot owner has a measured need; do not implement all nine manifest concepts by default.

## Feature decision

No additional broad feature is required before the private laptop handoff. The product already covers the clearest small-business loop: understand the business, find or record a prospect, schedule follow-up work, create a quote and retain a recoverable local record. The highest-value next action is real recipient-laptop acceptance, not another unverified integration.
