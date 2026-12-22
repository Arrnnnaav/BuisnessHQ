# UIBuilder launch resources and YOUPI PG assessment

Reviewed 2026-10-17. UIBuilder is at `D:/PROJECTS/UIBuilder`; its independent ABizCreator website is `D:/UiBuildProj/abizcreator`. The payment repository inspected was [`gxurav1710/YouPI-PG`](https://github.com/gxurav1710/YouPI-PG), commit `242969c`. This is an integration assessment, not a payment or deployment acceptance receipt.

## What UIBuilder can close

| BusinessOS launch dependency | Existing UIBuilder resource | Current evidence / next action |
|---|---|---|
| A real website and usable SEO maintenance target | `company-site` pipeline, marketing starter, `seo.manifest.json`, `/connect`, independent Git repository | BusinessOS `npm run site:check -- --site=D:/UiBuildProj/abizcreator` now **passes** the local contract for `https://abizcreator.com`. UIBuilder's current `docs/STATE.md` says G3/G3.5 have not passed; local contract success does not prove this build is live. |
| Website production audit | `.claude/agents/production-auditor.md`, `templates/prompts/PRODUCTION_READINESS_AUDIT.md`, site `docs/PRODUCTION_READINESS_REPORT.md` | Use its current report to close actual route, performance, security and release defects. It cannot approve the site or deploy it. |
| Final browser, accessibility, SEO and performance checks | `.claude/agents/ship.md`, `scripts/gate.mjs`, site `pnpm check`, Playwright, site `docs/QA_REPORT.md` and `docs/LAUNCH_DAY_CHECKLIST.md` | The 2026-10-17 site state records 7 failing mobile LCP medians in a 120-audit run, plus final source-bound checks still needed. Fix and rerun the unchanged G3 threshold, then prepare the G3.5 review. |
| Named HTTPS host, DNS, mail and post-launch evidence | `.claude/agents/domain-ops.md`, site `docs/RELEASE_REVIEW.md` | Client-owned Cloudflare target/account, exact G3.5 receipt, current build, DNS/TLS and live contact delivery are missing. `domain-ops` can prepare values and verify after an approved deployment. |
| BusinessOS site connection | `.claude/commands/connect.md` and BusinessOS Website connection | After an approved independent deployment, owner supplies a repo-scoped GitHub credential directly in BusinessOS. Audit first with external writes off; a typed PR and pinned publish each require their own review. |

`node scripts/health.mjs` passes 56 UIBuilder harness checks. `node scripts/agent-bootstrap.mjs --task review --project D:/UiBuildProj/abizcreator` reports no required missing skill; only an optional web-design-guidelines parity gap. Existing `frontend-design`, Playwright and the site rules cover this review. No agent installation or new paid tool is needed to resolve the present G3 blocker. UIBuilder cannot sign BusinessOS's desktop installer, replace its JSON runtime, create its commercial billing model or provide customer provider credentials.

## Can YOUPI PG serve as BusinessOS billing?

**Potentially as a separately hosted, India-only one-time UPI checkout pilot after permission and verification. It does not close the general-launch subscription/billing blocker today.**

| Finding | Consequence |
|---|---|
| The [README](https://github.com/gxurav1710/YouPI-PG#readme) describes self-hosted INR UPI/COD checkout, a queue, SMS/Gmail/Android banking observers and signed merchant webhooks. Its [merchant guide](https://github.com/gxurav1710/YouPI-PG/blob/main/docs/MERCHANT_INTEGRATION.md) defines payment creation and four outcomes. | A BusinessOS backend could create a one-time INR order and accept a signed server webhook. Browser success is only display feedback, never an entitlement trigger. |
| The repository's `package.json` says `license: Commercial`; its tree has no `LICENSE` file, while the README's `LICENSE` link returns 404. | Commercial self-hosting, copying code, bundling the SDK and white-label rights are **not established**. Obtain written terms from the maintainer first. Public visibility on GitHub is not a commercial grant. |
| The merchant guide says `npm install @youpi/merchant-sdk`; `npm view @youpi/merchant-sdk` returned npm `E404` on this review date. | The documented SDK install path is unavailable. If terms permit integration, use a reviewed direct HTTP adapter against a pinned self-hosted instance, or obtain a published/private package and provenance from the maintainer. |
| The inspected merchant payment route supports orders and idempotency keys, but the payment API/SDK search found no subscription, recurring charge, refund, invoice or tax lifecycle. The README's one-slot queue is per receiving VPA. | BusinessOS still needs its own plans, invoices, entitlements, renewal/dunning, refund handling and cancellation. One-time UPI collection cannot silently stand in for recurring subscriptions or all-country payments. |
| Bank SMS/Gmail/Android observation is the claimed source of payment confirmation. | This needs independent reconciliation and failure testing for delayed/missing/duplicate alerts, observer outage, refunds and disputes. Do not treat the README's correctness or fee claims as verified. Bank/NPCI terms and applicable payment obligations need review for the actual merchant setup; [NPCI's merchant FAQ](https://www.npci.org.in/what-we-do/upi/faqs) describes merchant acceptance as dependent on the bank arrangement. |

### Integration route if permission and commercial fit are confirmed

1. Keep YOUPI as a separate merchant service under the operator's licensed deployment, with its own secrets, data store, TLS, backups and monitoring. Do not ship its server or Android observer inside the BusinessOS desktop installer.
2. Add a provider-neutral BusinessOS billing order containing tenant ID, plan, amount in integer minor units, currency, renewal period and a stable order/idempotency key. Create the YOUPI payment server-side only for supported INR one-time orders; never let the browser set its price or tenant.
3. On the BusinessOS webhook, verify the HMAC over the **raw bytes**, timestamp/replay window, delivery ID and expected merchant/order/amount/currency. Persist each delivery and state transition transactionally. Grant an entitlement only after a matching authoritative `SUCCESS`; duplicates must be no-ops. Reconcile periodically against the provider and merchant bank record.
4. Build customer-visible pending/failed/expired states, support escalation, cancellation and manual refund/reconciliation flows. If recurring collection is required, select and separately accept a provider/mandate product that actually supplies that lifecycle.
5. Before enabling: obtain the license, review the code and deployment, run a controlled merchant account test of success/failure/late/duplicate events, test restore and alert outages, and review the legal/bank arrangement for the exact business model.

No YOUPI code, SDK, checkout script, bank observer or payment endpoint was added to BusinessOS in this assessment.
