# Meta App Review Preparation

This document prepares the BusinessOS Meta integration for Meta's App Review, required to move from Development mode (dev-admin only) to live customer use of `ads_management` and related permissions.

## 1. Current Integration Scope

The `meta-ads-team` plugin and `integrations/meta/` module implement:

- **Meta OAuth** (PKCE) via `integrations/meta/oauth.mjs`
- **Marketing API client** (`integrations/meta/client.mjs`): ad accounts, campaigns, ad sets, ads, insights, pages, Instagram, lead gen, creatives, custom audiences
- **Webhook handler** (`integrations/meta/webhook.mjs`): leadgen, ad/adset/campaign status changes, page/IG activity
- **7-agent service** (`plugins/meta-ads-team/services/meta-ads-service.mjs`): strategy, copy, creative, campaign build (PAUSED first), optimization (auto low-risk + approval-gated budget), analysis, account management

## 2. Permissions Requested

| Permission | Why | App Review Needed |
|---|---|---|
| `ads_read` | Read campaigns/insights for dashboards | No (basic) |
| `ads_management` | Create PAUSED campaigns, activate via approval, budget changes | **Yes** |
| `pages_show_list` | List connected Pages | No |
| `instagram_basic` + `instagram_content_publish` | IG account/media read (publish optional, needs review) | Yes (for publish) |
| `leads_retrieval` | Fetch leadgen leads → CRM pipeline | **Yes** |
| `business_management` | Access ad accounts/pages under a Business | Yes |
| `pages_manage_metadata` / `pages_read_engagement` | Page metadata and engagement reads (reviews) | Conditional |

### Minimum viable first review
Start with **only** `ads_read` + `ads_management` + `business_management`. Add `leads_retrieval` after. Exclude publish permissions until customer pilot proves read/create-only safety.

## 3. Sensitive Events (why App Review matters)

Per Meta policy, apps "must be in Development mode unless approved." Key triggers:
- Any non-admin/developer using the app
- Using `ads_management` beyond the app admin's own ad account
- Accessing leads/Instagram content at scale

BusinessOS itself enforces a safety posture that supports review:
- Campaigns are **always created PAUSED** — never delivering by default
- Activation and budget changes require an approved owner workflow ("Needs You")
- Global external-writes kill switch
- Budget change caps (max 1.5× current)
- Full audit trail for every Meta write

## 4. Pre-Review Checklist (in-app)

Before submitting:

1. **Create a Meta Developer App** in Business Manager (type: Business), add Marketing API + Facebook Login for Business products.
2. **Link the Business ad account + Page** the app owns.
3. **Set the OAuth redirect URI**: `https://<your-host>/api/meta/oauth/callback`.
4. **Verify business**: complete Business Verification (ABizCreator legal entity docs).
5. **Privacy Policy + Terms**: host publicly; reference in App Privacy settings.
6. **Add BusinessOS as a test user** (or create a second test admin) and run the read + create (PAUSED) flows from that account's perspective.
7. **Screenshots/video**: capture a campaign being created in PAUSED state, an approval being required, and the audit log entry.

## 5. App Review Submission Package

### App Review Form fields
- **User-facing name**: "BusinessOS – AI Business Operations"
- **App type**: Business
- **Detailed description**: Explain the app helps small businesses manage Meta advertising with AI, always creating paused campaigns and requiring owner approval before activation.
- **Use case / category**: Advertising / Business management
- **Platform choice**: Web
- **Permissions requested and purpose**: State exactly which permissions and why (see table above).
- **Business use**: The app operates for third parties (customer accounts), so select "business" use, not "personal".

### Required supporting materials (dependent on business verification)
- **Privacy Policy URL**
- **Category: Business Tools**
- **Video demonstration** (screen recording of the full flow)
- **When the user is to be shown data**: after connecting their account
- **Details required for `ads_management`**:
  - The app creates campaigns only after the user selects and approves them.
  - The app does not delete campaigns or change budgets beyond the approved ceiling.
- **Details for `leads_retrieval`**:
  - Leads are stored locally per-tenant and never shared; used only to populate the owner's CRM.
  - Lead data is not used for retargeting or sold.

## 6. Data Use / Privacy

- Credentials (access + long-lived tokens) are stored **encrypted** in the Credential Vault; never logged.
- Webhook signatures (`X-Hub-Signature-256`) verified with the app secret; constant-time compare.
- Tenant isolation: the control plane only sees ids/versions/health (telemetry allowlist), never customer content.
- Include a Data Processing Addendum statement in the Privacy Policy covering ad data.

## 7. Post-Review Rollout

After approval, follow the staged ladder:
1. **Read-only sync** (real ABizCreator accounts)
2. **Draft mode** (internal assets, no external write)
3. **Owner approval mode** (one approved review reply / paused campaign)
4. **Canary** (1 campaign, strictly capped budget, daily monitoring)
5. **Limited production** (budget + volume caps, webhook leads live)

Add `ads_management` permission token configuration under the operator console (env or vault) once approved.

## 8. Risk & Compliance Notes

- Do **not** use fake credentials for live providers (per META_INTEGRATION_SPEC).
- If App Review is rejected, address the specific missing material rather than re-submitting blindly.
- Maintain separate OAuth clients/credentials per environment (Dev/Demo/Staging/Prod).
- Never store Meta tokens in source control; use the encrypted vault or deployment secret manager.

## 9. Ownership

- BusinessOS Team owns the Meta App Review application.
- ABizCreator (as first client) provides the business verification documents and consents to the read/create-only pilot scope.
