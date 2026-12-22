# UIBuilder and BusinessOS website lifecycle

Reviewed: 2026-10-15. UIBuilder: `D:/PROJECTS/UIBuilder`. BusinessOS: `D:/PROJECTS/ABC/business-os`. Website source: `D:/UiBuildProj/<slug>` in its own Git repository.

## Responsibilities

UIBuilder designs, implements and validates websites. BusinessOS learns the business, detects ongoing opportunities, asks for approvals, tracks approved changes and measures outcomes. The website's repository and hosting account remain client-owned.

```mermaid
flowchart LR
  U[UIBuilder design and build gates] --> S[Independent website repository]
  S --> H[Client-owned hosting]
  H --> B[BusinessOS audit and business evidence]
  B --> P[Manifest-limited proposal]
  P --> A[Owner approves exact change]
  A --> R[Owned PR and preview]
  R --> M[Separate owner publish approval at pinned SHA]
  M --> H
  B --> C[Broader website change brief]
  C --> U
```

## Existing connection

UIBuilder already supplies `.claude/commands/connect.md`; BusinessOS already supplies `integrations/git-site/connector.mjs`, `core/integrations/site-connector.mjs`, `plugins/seo/site-fix-service.mjs`, WebsiteConnection, SiteFindings and GitSiteCards. Reuse these components and the existing approval/experiment/audit stores.

The current connector contract permits:

| File | Type | What can change |
|---|---|---|
| `content/seo/routes.json` | `meta` | Titles, descriptions and route metadata |
| `content/schema/*.json` | `jsonld` | Structured business/page data grounded in verified facts |
| `content/faq/*.json` | `faq` | Answer content rendered by the site's FAQ implementation |
| `public/llms.txt` | `llms_txt` | Public machine-readable business information |
| `content/seo/crawlers.json` | `crawler_policy` | Explicit crawler policy consumed by robots generation |

The default-branch `seo.manifest.json` is authoritative. The connector cannot edit the manifest itself, source code or undeclared paths. Git policy denies force pushes and changes outside the manifest. WordPress remains staging-only and follows a different connector path.

## Read-only handoff preflight

From BusinessOS:

```powershell
npm run site:check -- --site=D:/UiBuildProj/<slug>
```

This newly added checker reuses BusinessOS's real manifest parser and five payload validators. It checks a real HTTPS URL, declared default branch, existing editable files/patterns, path containment and payload format. It prints paths and validation results without file contents or credentials and performs no network calls or writes.

**PASS is a local contract result only.** It does not check whether pages consume the data, the repository is pushed, the provider token is valid, owner gates passed, host previews work, or the live site is deployed. UIBuilder G3/G3.5 and the live acceptance flow remain necessary.

2026-10-11 results: the starter and fresh ABizCreator scaffold are BLOCKED by `https://example.com` and short `/contact` and `/styleguide` titles. Resolve those as part of customer build/configuration; do not invent a live URL or bypass pending design approval.

2026-10-12 follow-up: the local `D:/UiBuildProj/demo` and `arnav-portfolio` scaffolds have the same placeholder URL and short-title contract failures. `abizcreator/docs/STATE.md` still records G2/G2.5 and production/deployment gates as pending; `arnav-portfolio/docs/STATE.md` records G1 approval but G2/build/deployment pending. None is an approved, deployed staging target for a live publish/revert acceptance test.

2026-10-15 recheck: `npm run site:check -- --site=D:/UiBuildProj/abizcreator` remains **BLOCKED** on `https://example.com` and the `/contact` (19 characters) and `/styleguide` (22 characters) titles; the other declared payload checks pass. The current `abizcreator/docs/STATE.md` records an owner-selected Electric Blue design and a frozen review packet, but G2/G2.5 exact artifact approvals, production implementation, named-target release approval and deployment are still pending. No staging URL or provider account was connected for live acceptance.

2026-10-16 recheck: the same local `site:check` now **passes** after the site source adopted `https://abizcreator.com` and valid route metadata. This supersedes the earlier placeholder URL result. The site still has no Git remote or deployed staging URL, and its G3/G3.5 release gates remain pending. The UIBuilder marketing starter and local ABizCreator site now both have an optional server-side BusinessOS CRM intake handoff. Neither has a live provider acceptance receipt. See [staging setup](STAGING_SETUP.md).

2026-10-17 recheck: the same `site:check` command now **PASSES** for the local `abizcreator` repo at `https://abizcreator.com`; the earlier placeholder/title blockers above are historical. UIBuilder's current `docs/STATE.md` still records seven failing mobile LCP medians in a 120-audit run, pending final checks, and no G3/G3.5 acceptance. This contract pass does not make the site a deployed BusinessOS staging target. The [launch-resource review](archive/UIBUILDER_YOUPI_REVIEW_2026-10-17.md) maps the agents and missing receipts.

## First real connection

1. Finish the site's required UIBuilder gates and named launch approval. Read the current site `docs/STATE.md`, rather than treating a historical milestone as a delivered website.
2. Confirm every public route consumes the SEO files and all schema/FAQ/crawler content is accurate. Run site quality checks and `site:check`.
3. Record repository URL, live HTTPS URL, default branch, host and release SHA. Keep hosting/DNS/analytics accounts under the client's control.
4. Use an isolated BusinessOS workspace. Complete business facts, service areas, actual services and prices; leave external writes off for the initial audit.
5. The owner enters a one-repository fine-grained PAT directly into BusinessOS Website connection. Contents and Pull requests write permissions are required for the existing connector. Never put the PAT in a handoff, browser trace, URL, file or chat.
6. `POST /api/sites` checks access and the manifest before vault storage. `GET /api/sites/health` checks connectivity; `GET /api/sites/file?path=...` reads only declared files. `GET /api/sites/audit` creates audit evidence.
7. Review a small typed fix using the existing proposal UI/API. The first approval opens an owned PR. Wait for a preview corresponding to the approved head.
8. Inspect the preview, then request the separate pinned publish approval. Publication must recheck the external-write switch, PR ownership/head and approval payload.
9. Verify the actual live response, retain deployment/audit receipts and measure later outcomes. A merge alone is not a successful website improvement.
10. Exercise rollback on the named staging target. After publication the connector opens a revert PR; that PR still needs review and publication approval. Opening it does not mean the live site has already reverted.

The current tests use fake GitHub/live-site responses. Real connection and hosting receipts are still required. No connection was created during this review.

## Route future website improvements to the right workflow

| Requested improvement | Responsible workflow | Required evidence |
|---|---|---|
| Title/meta/FAQ/schema/public crawler data | BusinessOS typed, manifest-limited proposal | Audit/business evidence, validated payload, exact diff, preview, separate publish approval and live verification |
| New service/landing page or changed IA | UIBuilder site scope/build workflow | Verified service facts, acceptance criteria, route/SEO contract updates and normal gates |
| Branding, typography, layout, imagery, animation | UIBuilder design and implementation | Owner-reviewed design artifacts, asset rights, accessibility/mobile/reduced-motion evidence and launch gate |
| Conversion improvements/CTA/contact forms | UIBuilder UX/frontend/backend | Current behavior and baseline, explicit expected behavior, validation/security/privacy tests and form delivery proof |
| Performance, media weights, bundle/rendering | UIBuilder frontend/ship | Measured baseline, equivalent-content change, browser/Lighthouse evidence and regression checks |
| Server/auth/payments/CMS integrations | UIBuilder backend/security with owner-scoped setup | Trust-boundary validation, provider evidence, secrets handling and failure/recovery tests |
| DNS/domain/TLS/mail records | Domain operations | Named owner approval, rollback record and live verification |
| Framer or another hosted visual editor | Separate reviewed adapter or deliberate export/rebuild | Actual editable-source ownership and a supported provider workflow; Git maintenance does not control an unrelated editor |

Do not expand `seo.manifest.json` to permit arbitrary JavaScript merely to make a broader improvement executable. Broader changes belong in the site's reviewed development workflow and need their own acceptance/gates.

## Proposed improvement brief for broader changes

This is a file contract to use during development; there is no new automatic dispatch API in this review. Keep it in the independent site's docs, for example `docs/changes/<id>.md`:

```markdown
# Website change: <id>
Business/workspace: <identifier>
Repository + current release SHA: <source>
Live URL + affected routes: <targets>
Owner's requested outcome: <plain language>
Observed issue: <evidence references, capture/measurement dates>
Verified company facts and permitted claims: <record ids>
Expected user behavior after the change: <acceptance criteria>
Affected files and contract/schema changes: <scope>
Original assets and rights: <provenance>
Constraints: <budget, privacy, performance, accessibility>
Validation required: <tests, browser checks, metrics>
Rollback approach: <revert/restore>
Owner reviews required: <exact artifacts and named target>
Result: <commit, deployment receipt, verification and later outcomes>
```

BusinessOS should retain only a reference and metadata summary in the existing task/experiment/audit model. UIBuilder should read the authorized site-local brief and produce its usual artifacts and handoffs. Neither product needs a duplicate customer SEO dashboard or a second approval system.

## Build the automatic bridge later

Add, in order: workspace/site identity mapping; safe export of a redacted improvement brief; status/commit/preview receipts; owner-approved dispatch; signed completion receipts; and outcome ingestion. Enforce tenant and repository ownership on every callback. No remote prompt/source may grant publishing permission or alter the gates.

Before automatic dispatch: validate the workflow manually on one real independent staging website. Before scaling: replace manual PAT onboarding with reviewed provider installations, add durable jobs and guarantee failed/retried requests cannot cross workspace boundaries.
