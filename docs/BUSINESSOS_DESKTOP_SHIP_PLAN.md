# BusinessOS desktop: step-by-step plan to ship

**Prepared:** 26 November 2026
**Purpose:** finish the Windows desktop product, make it useful for small-business owners, and prove that the exact release is safe to deliver.
**Status:** active implementation plan. Local engineering has reached an unsigned private-handoff checkpoint and completed the ledger, quote-to-cash, supplier bills/payables, India billing, consent-safe WhatsApp automation and approved social-calendar foundations. Text execution adapters exist for Google Business Profile, Facebook Pages and LinkedIn organizations; an immutable media companion enables hosted GBP/Facebook/Instagram images when a public HTTPS origin is deliberately configured. External signing, clean-machine acceptance, hosted deployment, real provider acceptance, LinkedIn image upload, GitHub CI, pilot, commercial decisions and the remaining business modules are still open. No unchecked item is a claim that work has been completed.

**Feature and agent audit:** the current 19-app catalog, agent boundaries, exact portable-artifact coverage and remaining private-handoff work are recorded in [Desktop feature and agent audit](DESKTOP_FEATURE_AGENT_AUDIT.md).

## 1. What success means

A small-business owner can install BusinessOS on a supported Windows computer, create or recover a workspace, record business details, find and review prospective customers, manage leads and appointments, produce a reviewed quote, back up and restore data, and get help when something fails. The signed release must pass the checks below on real clean machines. Data must survive restart, upgrade, backup/restore and ordinary uninstall.

For the narrower private/local laptop handoff, the build also provides a single-file portable executable and `START_HERE.md`. That milestone is satisfied when the exact portable artifact passes package verification plus real first-run, restart, sign-in and persistence checks in an isolated Windows profile. Public distribution remains subject to signing and the broader gates below.

The broader requested goal also includes the approved [small-business capability map](../CAPABILITY_MAP.md): quote-to-cash, payables, financial reports, POS, inventory, job operations, recurrence, hosted customer access, communications, broad social publishing, reputation, dependable **multi-device sync**, business insights and the research pipeline covering Agent Reach, Google Maps Scraper Kit, First Customer Finder, Lead Signal Scout and YC Outreach. A single-machine launch can be an earlier milestone, but it does **not** complete that broader goal while these intended capabilities remain unfinished.

### Scope decisions already recorded

- The initial desktop application is local-first and single-owner. Its local server listens on the computer; it is not a public website or shared cloud service.
- Device sync was previously excluded from release 0.1 and remains experimental/off by default. Complete Step 9 before promising or enabling it for customers. The owner can explicitly change that release decision.
- Public booking, public website-form intake and inbound webhooks need a separately hosted service. They are not delivered by installing the desktop app alone. If needed for the intended offer, complete Step 10 rather than imply they already work.
- The reviewed third-party projects are currently **import sources**, not bundled native tools. Agent Reach is a separate optional installation. Do not claim a one-click integrated research system until Step 8 is complete.

## 2. Current starting point

- A clean Windows package was rebuilt on 27 November 2026. The generated `dist-desktop/desktop-build.json` is the authoritative record binding its source commit and installer, portable, unpacked executable and ASAR SHA-256 hashes; every rebuild changes that evidence. Package verification, packaged-server startup and the isolated portable first-run/restart journey pass. The release gate correctly reports **BLOCKED** because the installer and packaged executable are unsigned and no independent recipient-laptop acceptance receipt exists for the exact installer hash.
- Source tests, desktop-core tests and several isolated packaged walkthroughs have passed, including sign-in, recovery, tasks, research-to-quote, event logs and encrypted backup/restore. Some dialogs and network failures were simulated. These do not establish clean-installed-app acceptance.
- The exact portable executable now also passes an isolated first-run owner journey covering business profile, tasks, CRM and quotation installation, a reviewed prospect, a linked quote, clean shutdown, relaunch, sign-in and persistence. This strengthens artifact evidence but does not replace the recipient-laptop acceptance receipt.
- The approved `financial-core` module is implemented in commits `831fabd` through `c943f23`: owner-scoped chart of accounts, immutable balanced journals, idempotency, reversals, locked periods, trial balance, integrity chain, authenticated APIs, audit events, encrypted recovery/export and a lazy-loaded responsive Accounting workspace. Full project tests, lint, dashboard build and desktop tests pass. Automated Chrome DevTools inspection was unavailable in the current session, so real-browser accessibility and visual acceptance remain required before promotion.
- Quote-to-cash is implemented: accepted quotes can become numbered receivable invoices, partial/full payments and credit notes post to the immutable ledger, aging and overdue tasks are available, and printable/exported records retain their accounting links.
- Core financial statements are implemented as read-only projections of the verified ledger: period-filtered profit and loss, as-of balance sheet with cumulative current earnings, account-level general ledger with opening/running/closing natural balances and formula-safe CSV. Authenticated API tests prove owner isolation and that report generation does not mutate journals. Cash-flow classification, comparisons, budgets and bank reconciliation remain separate work.
- India billing is implemented for local sales: reusable create/update/delete templates, Indian financial-year numbering, GST intra/inter-state calculation, bill of supply and non-GST modes, reverse-charge disclosure, GSTIN/state consistency checks, cash/credit ledger posting, sales history and printable bills. It deliberately does not fabricate an IRP acknowledgement, IRN or government-signed QR code; authorised e-invoice integration remains separate work.
- WhatsApp outbound automation is implemented around Meta-approved templates: purpose-specific consent evidence, opt-out cancellation, a default-off kill switch, quiet hours, account/recipient caps, exact scheduling, delivery-state retention, signed webhook reuse and encrypted credentials. Live acceptance still needs a real Meta business account, approved templates and a reachable HTTPS webhook for inbound delivery receipts; a local laptop alone cannot receive public callbacks.
- The shared social calendar now stores evidence-linked keywords, immutable revisions, media hashes, exact owner approval, per-network jobs, uncertain outcomes, audit/export and a one-minute local scheduler. It creates different network drafts from verified profile/catalog/Search Console evidence. Text execution covers Google Business Profile, Facebook Pages and LinkedIn organizations. Hosted immutable images cover GBP, Facebook and Instagram only when `BUSINESSOS_PUBLIC_ORIGIN` is a deployed public HTTPS origin; local-laptop images remain private and cannot be fetched by providers. LinkedIn image upload and every real-account permission/app-review acceptance remain open.
- Full bookkeeping remains incomplete despite the ledger, financial statements, sales and supplier-payables flows. Supplier records, immutable bills/paid expenses, partial payments, reversals, AP aging, overdue tasks, general ledger, profit and loss and balance sheet are implemented; attachments, recurring bills, vendor credits, purchase orders, bank reconciliation, cash flow and comparative/budget reports remain open, as do POS, inventory, jobs, recurrence, hosted customer operations, reputation, team sync and consolidated insights. Track them in [the implementation backlog](../tasks/todo.md).
- `npm run test:release-safety` passed at `8c51b3f` with 85 Node foundation cases and all downstream self-tests. After the immutable media and verified-content additions, 89 foundation cases, the intentional 65+ MiB backup/restore case, all downstream self-tests, lint and the production dashboard build passed at `65db135`. The current private-handoff package additionally passed all 37 desktop release tests, manifest/hash verification, packaged-server smoke testing and the portable first-run/restart persistence journey. This is not independent clean-machine, hosted-deployment or real-provider acceptance.
- Customer and task sync have passed isolated two-profile experiments. They still need independent security review and testing on two actual installed computers.
- Live Agent Reach 1.6.0 search has returned schema 1 results and a synthetic lead retained its source. All five research sources now have pinned reviewed revisions, support/privacy guidance and bounded import/connector tests; representative Finder and Scout upstream examples pass as demo data. Clean-machine Agent Reach setup, real pilot relevance and commercial/provider acceptance remain open. See [research source compatibility](RESEARCH_SOURCE_COMPATIBILITY.md).
- The release candidate is isolated on local branch `release/desktop-0.1-candidate` in coherent local commits and the working tree was clean at the recorded build. The verification workflow is tracked in this candidate. GitHub `main` protection and an actual hosted workflow run remain unverified; do not push, merge or publish until review and release authorization are supplied.
- A recent snapshot secret scan found **one private-key match** in an untracked generated test workspace under `.tmp/desktop-build-20261126`. The matching test creates a demo key, but the finding and all publishable inputs must be reviewed and a clean scan recorded before publication. Do not publish the generated key or raw scan output. Ignored runtime data and nested archives were outside that scan.
- Automatic approval review previously rejected recursive removal of `.tmp/desktop-build-20261126` as blocked by policy; it did not state a more specific reason. The directory remains. Do not retry or work around that rejection; resolve its disposition through an authorized process.
- The system drive remains critically low (about 70–80 MB free during the financial-core verification). Test temporary files were redirected to `D:` for the intentional 65+ MiB restore case. Recheck before building or installing, use an isolated test environment, and never reset, inspect unnecessarily, overwrite or delete the owner's `data` workspace.

Evidence and detailed history: [desktop launch handoff](archive/DESKTOP_LAUNCH_HANDOFF.md), [desktop release plan](DESKTOP_RELEASE_PLAN.md), [commercial launch draft](COMMERCIAL_LAUNCH_DRAFT.md), and [project ship backlog](SHIP_PLAN.md).

## 3. Decisions and resources the owner must supply

| Needed | Why | Blocks |
| --- | --- | --- |
| Publisher/legal name and a suitable Windows code-signing certificate | Sign and verify the identity shown by the installer and executable | Steps 5–7 |
| Support email and support process | Give owners a real way to get help | Steps 6–7 |
| Target customers and first paid outcome | Choose which workflows and integrations must work on day one | Steps 1, 8 and 11 |
| Price, currency, licence model, refund/cancellation terms, and purchase fulfillment | Make an honest offer and deliver updates | Step 11 |
| Clean Windows test computer or disposable Windows VM; second computer for sync | Prove installation, upgrade, recovery and two-device behavior without affecting existing data | Steps 6 and 9 |
| Provider test accounts and spend limits, where integrations are offered | Verify real integrations and their failure/revocation paths | Steps 8–10 |
| Decision on initial release scope: single-machine pilot or sync included | Determines which acceptance gate must pass before any pilot | Steps 1, 7 and 9 |

Do not send certificate files, private keys, passwords or customer backups in chat. Configure secrets through the chosen secure CI mechanism when the signing path is ready.

## 4. Ordered implementation and verification

### Step 1 — Agree on the first owner journey and release scope

**Owner:** product owner with engineering. **Depends on:** owner decisions above.

- [ ] Select one or two target small-business types and a concrete first outcome, such as “find a prospect, record a follow-up, and create a quote.”
- [ ] Write the day-one feature list, supported Windows versions, exclusions, provider prerequisites and success measures. Treat a currently serviced Windows 11 version as the recommended baseline; decide separately whether to support Windows 10 with its applicable servicing/ESU status.
- [ ] Decide whether the first pilot is single-machine only or must include sync. Confirm whether public booking or inbound messaging requires a hosted companion.

**Done when:** a new owner can understand what the first release can and cannot do, and a named person has accepted the scope. See [commercial launch draft](COMMERCIAL_LAUNCH_DRAFT.md).

### Step 2 — Make the working tree safe and reviewable

**Owner:** engineering/reviewer. **Depends on:** Step 1 for release scope; can begin immediately.

- [ ] Inventory tracked changes and untracked files by feature and ownership. Separate application source, tests, CI, documentation, build outputs, generated test data and personal/workspace data. Preserve all existing work; do not stage the entire tree indiscriminately.
- [ ] Review the private-key scan match in the generated test workspace. Confirm its origin without exposing the value, keep generated keys and temporary artifacts out of publication, and resolve the rejected cleanup through an authorized process.
- [ ] Run a dedicated secret scan on Git history and the exact reviewed files proposed for publication. Review findings, large files, ignored files that could be packaged, and nested archives separately. Record scope and results; a clean scan is not proof of no secrets.
- [ ] Break the intended changes into coherent, reviewable commits or a release branch. Independently review security-sensitive authentication, backup, sync, research integrations and release code. Preserve unrelated changes and do not publish unreviewed customer or test data to the public repository.

**Done when:** a named reviewer can inspect the precise release diff, its source is tracked in a clean checkout, findings are resolved, and `git diff --check` and the chosen secret scan pass. No owner workspace was modified. The automatic cleanup rejection is explicitly resolved rather than bypassed.

### Step 3 — Prove account access and data recovery

**Owner:** engineering plus independent tester. **Depends on:** Step 2 for a reviewable candidate.

- [ ] Verify first run, registration, sign-in/out, password changes, rate limits, recovery-code creation/rotation, lost-response handling, corrupt/missing account storage and local session storage failure.
- [ ] Verify encrypted backup and restore using the packaged app: wrong password, damaged archive, interrupted operation, disk full, restart, preserved workspace, disabled external writes and cleared sync pairings after restore.
- [ ] Verify normal and unexpected exit, single-instance/data lock behavior and recovery guidance. Exercise an actual offline start and reconnect on the clean test machine.

**Done when:** a tester can recover a synthetic owner's data and access on a clean machine without relying on simulated dialogs, and the result includes elapsed recovery time and any limitations. Focused checks include `npm run test:desktop`, `node --test tests/desktop-backup-enospc.test.mjs`, `python tests/auth-storage-ui.e2e.py --packaged` and the installed-app walkthrough.

### Step 4 — Complete the useful business workflow

**Owner:** engineering and pilot testers. **Depends on:** Steps 1–3.

- [ ] Walk a new owner through profile and currency/time-zone setup, installing CRM, creating/importing contacts and leads, entering a follow-up, managing tasks and appointments, and preparing, approving and exporting a quote.
- [ ] Exercise edit, delete, export, duplicate detection, malformed responses, network loss and retry for the same journey. Verify calendar behavior across time zones and daylight-saving transitions; document or fix remaining hosted-booking differences.
- [ ] Check keyboard navigation, screen-reader labels, error messages, high zoom, ordinary display scaling and supported display sizes with a customer-sized synthetic workspace. Fix blockers and repeat the affected journey.

**Done when:** the owner completes the selected outcome without developer intervention, data survives restart, pricing/quote facts are accurate, and no feature implies a message, booking or external update happened when it did not. Validate with the packaged browser tests and real installed-app walkthrough.

### Step 5 — Establish reviewed CI and build provenance

**Owner:** engineering/reviewer. **Depends on:** Step 2.

- [ ] Review the local `.github/workflows/verify.yml` and include all required source, fixtures and scripts in the reviewed branch. Confirm GitHub permissions, branch/ruleset protection and required checks appropriate to the public repository.
- [ ] Run the workflow on the reviewed commit: clean install, lint, full tests, dependency and secret scans, desktop build, packaged smoke, auth, backup, research and appointment checks. Fix failures without weakening gates.
- [ ] Record the commit, CI run, dependencies and test artifact hashes. Confirm no temporary workspaces, credentials, private keys, or owner data enter Git or the installer.

**Done when:** the actual GitHub run is green for the exact reviewed commit and an independent reviewer can trace the candidate to that run. A locally parsed workflow or a local manifest alone does not satisfy this step.

### Step 6 — Sign and accept the exact Windows installer

**Owner:** release owner and independent tester. **Depends on:** Steps 2, 3, 4 and 5; publisher/certificate/support details.

- [ ] Configure the approved signing certificate and secrets securely in CI; build a signed acceptance candidate from the reviewed commit. Verify Windows Authenticode signatures on installer and installed executable and compare the publisher with the intended legal identity.
- [ ] On a clean machine for each offered Windows version, test installation, first launch, registration/sign-in, upgrade, reinstall, backup/restore, ordinary uninstall and recovery. Confirm uninstall and rollback preserve owner data; test the explicit data-deletion option only in a disposable workspace.
- [ ] Test offline/reconnect, second-instance lock, high zoom, unexpected local-server exit, support diagnostics and a customer-sized workspace. Record defects and retest after fixes.
- [ ] Complete the acceptance receipt for the **exact installer SHA-256** only after the checks actually pass. Run `npm run release:desktop` from the matching clean source revision and resolve every gate. Rebuilding requires a new hash and renewed acceptance.

Execute the evidence contract in [Windows desktop acceptance](DESKTOP_ACCEPTANCE.md); its schema 2 receipt binds the clean-machine environment, packaged source commit and full installed-owner journey to the exact installer.

**Done when:** release preflight reports `PASS`, the signer is independently verified, and signed artifacts, test evidence, restore/rollback steps and acceptance receipt are retained. An unsigned test installer is not a release candidate.

### Step 7 — Run a controlled single-machine pilot, if chosen

**Owner:** product/support and pilot customers. **Depends on:** Steps 1–6 and an explicit pilot offer.

- [ ] Prepare the download, onboarding instructions, support contact, update procedure, privacy/retention and incident/rollback runbooks; agree on pilot duration and success measures before inviting users.
- [ ] With consent, observe several owners completing the same core workflow with their own data and provider accounts. Track onboarding completion, time to first useful result, failures, support load and willingness to continue. Do not collect private data without the owner's consent.
- [ ] Fix critical findings, verify backups and updates, and decide whether evidence supports a broader launch.

**Done when:** the pilot meets the agreed thresholds and owners can operate and recover without a developer. A single-machine pilot does not by itself complete Steps 8–10 or the broader sync goal.

### Step 8 — Finish the customer-finding research pipeline

**Owner:** engineering, product and license reviewer. **Depends on:** Steps 1–4; provider test accounts as applicable.

- [ ] Decide whether each named project is an import-only source, a separate tool, a direct integration, or out of scope; document why. Review the exact upstream revisions, dependencies, licenses, commercial rights and data-provider terms before copying code, bundling or running automated collection. Google Maps Scraper Kit is identified as AGPL-3.0 and also describes a commercial license; the other reviewed project repositories identify MIT. Labels alone are not legal clearance.
- [ ] For **Agent Reach**, verify setup on a clean supported machine, configuration, failure messages, network/provider limits and end-to-end search → source review → saved lead. Keep the owner in control of queries and any external disclosure.
- [ ] For **Google Maps Scraper Kit**, **First Customer Finder**, **Lead Signal Scout**, and **YC Outreach**, test actual representative outputs and versions, validate bounded input, preserve source links and review dates, handle malformed/duplicate/fictional data, and make installation and import understandable to a nontechnical owner. Do not import guessed email addresses as verified facts.
- [ ] Test real customer relevance with consenting pilot owners. Make clear that a listing or model suggestion is not a confirmed buying signal and that no outreach is sent without the owner's explicit action.

**Done when:** each advertised integration has an evidence-backed setup and support status, real output is correctly reviewed into a lead, legal/provider constraints are resolved, and owners can get a useful result without depending on a developer. The present parsers and one local Agent Reach live search are partial evidence only.

### Step 9 — Make device sync reliable and safe

**Owner:** sync engineer, independent security reviewer and tester. **Depends on:** Steps 2, 3, 5 and access to two clean installed machines.

- [ ] Decide exactly which records sync and define pairing, encryption, device identity, user consent, conflicts, deletes, replay protection, backup/restore and lost-device recovery. Review the protocol and key lifecycle independently.
- [ ] Run end-to-end pairing and transfers on two installed computers, including offline/reconnect, partial or repeated transfers, conflicts, simultaneous edits, interruption, corrupted files, clock differences, backup/restore and revocation.
- [ ] Document limitations and recovery; prove tests cover the promised record types. Keep sync disabled by default until acceptance and make the UI/offer consistent with the owner's release decision.

**Done when:** an independent security review is resolved, two-machine acceptance passes for the named build and record types, and owners can resolve conflicts and recover without data loss. Passing two profiles on one computer is not sufficient.

### Step 10 — Add hosted inbound capabilities if they are required

**Owner:** engineering and operations. **Depends on:** Step 1 decision, a named hosting environment and provider accounts.

- [ ] Design the hosted HTTPS identity, storage, consent, rate limits, webhook verification, delivery/retry and desktop queue/sync contract.
- [ ] Implement and test one vertical path at a time, such as public booking → verified hosted request → desktop review. Add separate provider acceptance for email/WhatsApp or website forms if promised.
- [ ] Exercise deployment, monitoring, backups, recovery, rollback, abuse handling and data deletion in staging before offering it.

**Done when:** external customers can use the advertised path on a deployed, secured service and a desktop owner receives and handles it reliably. A loopback-only desktop URL does not meet this requirement. If the owner excludes inbound services from the offer, keep them clearly labeled and track this as later scope.

### Step 11 — Prepare and execute the broader launch

**Owner:** product, support, security and release owner. **Depends on:** Steps 1–8, plus Steps 9–10 for every advertised capability.

- [ ] Finalize publisher identity, support contact, pricing, fulfilment, updates, refunds/cancellation and legal/privacy review. Validate all website, marketplace and installer claims against what has actually passed acceptance.
- [ ] Confirm monitoring and support can diagnose failures without unnecessary customer data; exercise an incident, data export/restore, manual update and rollback using the exact artifacts.
- [ ] Review pilot outcomes and all open defects. Create release notes, hash, signed download and an owner-approved rollout/rollback decision. Do not make a release or merge/publish external changes until the actual candidate and approval requirements are satisfied.

**Done when:** every promised feature has named evidence, commercial and support operations are ready, the signed installer passes all gates, the owner approves release, and launch/rollback ownership is assigned. To declare the user's **full original goal** complete, Step 9 and all intended research integrations in Step 8 must also be completed—not merely deferred from 0.1.

## 5. Checkpoints and dependencies

1. **Review checkpoint:** Steps 1–2 complete; clean reviewed source and no unresolved secret findings.
2. **Desktop candidate checkpoint:** Steps 3–6 complete; signed exact artifact, clean-machine evidence and passing `release:desktop`.
3. **Pilot checkpoint:** Step 7 complete if the owner chooses an initial single-machine release.
4. **Full requested-goal checkpoint:** Steps 8–9 complete, plus Step 10 if hosted inbound features are part of the agreed offer; Step 11 passes with evidence for all promises.

## 6. Practical work order for the next session

1. **Completed and packaged locally on 27 November 2026:** quote-to-cash, India billing, consent-safe WhatsApp template automation, the approved social calendar, verified-evidence network copy, immutable hosted media, and execution adapters for Google Business Profile, Facebook, Instagram images and LinkedIn text. The latest foundation suite has 89 passing cases plus downstream self-tests; lint and the production dashboard build pass. The clean current revision now has hash-bound installer and portable artifacts that pass local package and isolated-profile verification. They remain private test artifacts until signed and independently accepted on the recipient laptop.
2. Deploy and accept the immutable media companion at a named public HTTPS origin, add LinkedIn image upload, and run sandbox and real-account acceptance for Meta, Google, LinkedIn and WhatsApp permissions, revocation, policy rejection, time zones, uncertain outcomes and delivery callbacks. Do not advertise local-laptop image publishing or inbound webhooks.
3. Continue the remaining dependency order in [the capability map](../CAPABILITY_MAP.md): payables/reports → POS/inventory → jobs/recurrence → hosted customer operations/reputation → team sync → insights. Require a reviewed specification and evidence checkpoint for every module.
4. Obtain publisher identity, certificate availability, support email, clean Windows test environment, second sync machine, pilot audience and commercial offer decisions from the owner.
5. Independently review the candidate history from `7fe4605` through the current branch head, including authentication, accounting, communications, provider adapters, backup, sync, research and release boundaries. Resolve the generated private-key test-workspace disposition through an authorized process without exposing the key or bypassing policy.
6. Run the tracked verification workflow on the reviewed GitHub commit, configure branch protection, retain the CI run identity and rebuild with the approved signing certificate.
7. Execute clean-machine installed-app acceptance and create a receipt bound to the newly signed installer hash. Re-run `npm run release:desktop`; never reuse an acceptance receipt after rebuilding.
8. Complete clean-machine Agent Reach setup, representative real-source research pilots, Maps/provider/legal acceptance and two-installed-machine sync security work before advertising those capabilities or declaring the broader goal done.

No calendar estimate is supplied: scope, reviewer availability, certificate procurement, provider access and pilot recruitment are not yet known. Estimate each step after the owner decisions and source review, and update this plan as evidence changes.
