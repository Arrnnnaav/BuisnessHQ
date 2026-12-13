# Meta (Facebook/Instagram) Integration Spec

Status: planned. The `meta-ads-team` plugin ships research/strategy/safety scaffolding with tests passing; **no Meta OAuth, Marketing API writes, webhooks, or attribution exist yet**. This document is the executable plan to take it from preview to a safe real integration, following the repo's staging ladder (test lab → provider sandbox → read-only → draft → approval → canary).

Ground truth in-repo today:
- `plugins/meta-ads-team/` — 7-agent team contracts, safety skill, closed-loop workflow (approval gates: offer, creative, campaign.launch, budget.change, client.send).
- `plugins/meta-ads-team/services/safety.mjs`, `services/metrics.mjs` — guardrail + metrics logic.
- `integrations/meta/manifest.json` — connector placeholder.
- Existing OAuth pattern to copy: `integrations/google/search-console/oauth.mjs` (PKCE, state expiry, refresh flow) and `client.mjs` (thin API client with timeouts).

## 1. Scope

### In scope (phased)
1. Meta OAuth (Login for Business), token storage in the credential vault.
2. Read-only: ad accounts, campaigns, ad sets, ads, insights.
3. Draft creation: campaigns built as **paused** entities, never delivering.
4. Approval-gated activation: owner approves in "Needs You", then status flipped PAUSED → ACTIVE.
5. Webhooks: leadgen + ad status change events.
6. Attribution: UTM-driven lead → quote → won matching against CRM.

### Explicitly out of scope (v1)
- Automated budget mutation beyond a capped daily cap change with approval.
- Advantage+ / automated rules.
- Deleting campaigns or historical data (already in `deniedCapabilities`).

## 2. Meta App Setup (prerequisites, outside the repo)

1. Create a Meta Developer App (type: Business).
2. Add products: **Marketing API**, **Webhooks**, **Facebook Login for Business**.
3. Request permissions (start minimal):
   - `ads_read` (read campaigns/insights) — no App Review needed for app-owned/test accounts.
   - `ads_management` (create/pause campaigns) — requires **App Review** for production; works immediately for ad accounts owned by the app admin in "Development" mode.
4. Access tier: start on **Standard** access; apply for Advanced only when volume requires.
5. Configure:
   - OAuth redirect URI: `https://<host>/api/integrations/meta/oauth/callback`
   - Webhook callback: `https://<host>/api/integrations/meta/webhook`, verify token from vault.
6. Create a **Sysadmin-free test rig**: a test ad account + test Page under the owner's Meta Business for the sandbox stage.

## 3. Architecture

```text
integrations/meta/
├── oauth.mjs        # PKCE + state, mirrors search-console/oauth.mjs shape
├── client.mjs       # Marketing API v21.x; typed calls, rate-limit aware
├── webhook.mjs      # signature verify (X-Hub-Signature-256), dedupe, enqueue
├── mapper.mjs       # Meta objects <-> meta-ads-team contracts
└── manifest.json    # updated: real capabilities + permissions
```

Reuses core services: `credential-vault` (tokens), `policy-engine` + `workflow-engine` (approval-gated activation), `audit-log`, kill switch (`externalWritesEnabled` + per-plugin `meta.write.enabled`).

## 4. OAuth Flow

Mirror the Search Console implementation:

1. `GET /api/integrations/meta/oauth/start` → builds dialog URL:
   `https://www.facebook.com/v21.0/dialog/oauth?client_id=…&redirect_uri=…&state=<uuid>&scope=ads_read,ads_management&response_type=code`
2. Callback exchanges code at `graph.facebook.com/v21.0/oauth/access_token`.
3. Immediately exchange for a **long-lived token** (60 days) via `grant_type=fb_exchange_token`.
4. Store in vault under `meta.<ownerId>`: `{ accessToken, expiresAt, adAccountIds, pageIds }`.
5. Token refresh policy: Meta long-lived tokens do not auto-refresh; surface "Reconnect Meta" in Connected Accounts when `expiresAt < 7 days`.
6. Never log tokens; webhook/app-secret proof via `appsecret_proof` on every Graph call.

## 5. Read-Only Sync (Stage: real read-only)

Nightly + on-demand:

```text
GET /{ad-account-id}/campaigns?fields=name,status,objective,daily_budget
GET /{ad-account-id}/insights?level=campaign&fields=spend,impressions,clicks,ctr
GET /{page-id}/leadgen_forms  (names + ids only)
```

- Persist summaries to tenant store (`meta_assets`, last 25 syncs like pricing runs).
- Company Brain writes: observed CPL benchmarks, active campaign inventory.
- Zero writes in this stage. Health check: token validity + permission introspection via `/debug_token`.

## 6. Draft → Approve → Activate (the only write path)

Maps the existing closed-loop workflow gates to concrete calls:

| Workflow gate | Meta action | Safety |
|---|---|---|
| `campaign.plan.created` | nothing external | plan stored locally |
| approval `campaign.launch` | `POST /act_<id>/campaigns` with `status=PAUSED`, then ad set + ads, all PAUSED | payload frozen in approval preview (exact JSON shown to owner) |
| owner approves activation | `POST /<campaign-id> {status: "ACTIVE"}` | idempotency key = workflow id; budget cap check in `safety.mjs` BEFORE call |
| `budget.change` | `POST /<campaign-id> {daily_budget: X}` | hard cap: max(owner-set ceiling, min(requested, current × 1.5)); else blocked |

Guards:
- `deniedCapabilities` enforced in the action gateway: `meta_ads.unapproved_launch`, `meta_ads.unbounded_budget_change`, `meta_ads.delete_history`.
- Every write requires: tenant confirmed, token valid, kill switch off, approval workflow `completed`, idempotency key fresh, audit record pre-written.
- Dry-run first: `execution_options: ["validate_only"]` where supported.

## 7. Webhooks

- Subscribe to: `leadgen` (page scope), `ads` status changes.
- `webhook.mjs`: verify `X-Hub-Signature-256` with app secret from vault; constant-time compare; dedupe by entry id; enqueue as internal events on the event bus (`meta.lead.received`, `meta.ad.status.changed`).
- Lead retrieval: `GET /<lead-id>` with page token → creates CRM lead with source `meta_lead_ad`, triggering existing lead pipeline.
- Webhook endpoint must be publicly reachable → depends on hosted deployment (TLS). Until then, polling fallback every 15 min.

## 8. Attribution (honest version)

Without Meta Conversions API server events in v1, attribution uses:
- UTM parameters stamped on every ad URL (`utm_source=meta&utm_campaign={campaign_id}`).
- CRM lead capture records UTM → lead → quote → won chain (existing lead/quote pipeline).
- Reported as "UTM-attributed revenue", never as "Meta-reported ROAS" (those numbers diverge; the dashboard must say which truth it shows).
- CAPI server events are Phase 2 and require consent handling.

## 9. Rollout Stages (aligned with repo ladder)

1. **Test lab**: simulated Meta responses (extend `sandbox-connector`).
2. **App dev mode**: real OAuth, owner's test ad account, read-only sync.
3. **Draft mode**: create PAUSED campaign via approval, verify in Ads Manager.
4. **Approval mode**: activate ONE campaign with hard daily cap (e.g. ₹500/day).
5. **Canary**: 1 campaign, 1 ad set, 7 days, daily metric pull, owner sign-off to continue.
6. **Limited production**: budget caps per tenant, webhook leads live.

## 10. Acceptance Criteria

1. `integrations/meta` self-test: OAuth state expiry, webhook signature rejection, budget-cap enforcement, write-path gating (all with mocked Graph API).
2. E2E (dev-mode app): connect → sync real campaigns → propose budget change → approve → verify `daily_budget` changed in Meta UI → audit trail complete.
3. Kill switch test: disabling `meta.write.enabled` mid-flow blocks activation after approval.
4. Disconnect removes stored token and surfaces all Meta features as "reconnect required".
5. Attribution report shows UTM-sourced revenue only and labels it as such.

## 11. Environment Variables / Vault Keys

```
META_APP_ID, META_APP_SECRET        (operator-level config)
vault: meta.<ownerId> = { accessToken, expiresAt, adAccountIds, pageIds }
META_WEBHOOK_VERIFY_TOKEN           (vault)
```
