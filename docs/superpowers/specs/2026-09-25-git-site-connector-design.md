# Git-Site Connector — Design (R7)

Status: adopted 2026-09-25. Amends `2026-09-09-unified-platform-design.md` (D4 and the
"Explicitly not building" list) for git-based sites only.

## Purpose

BusinessOS maintains websites that the separate UIBuilder pipeline builds. Those sites are
Next.js repositories on GitHub, deployed by Vercel (personal / non-commercial) or
Cloudflare Workers (commercial clients). Each branch gets a preview URL.

The owner should see SEO, AEO and GEO findings in the dashboard, approve a fix, check it on a
preview, and publish it. All of this happens without a developer and without BusinessOS ever
changing anything the owner did not approve.

## Scope

In:
- A `SiteConnector` interface extracted from the WordPress staging connector.
- `GitSiteConnector`, which uses the GitHub REST API with a per-tenant, fine-grained PAT
  stored in the credential vault.
- AEO/GEO checks in the website auditor.
- Typed change payloads: `meta`, `jsonld`, `faq`, `llms_txt`, `crawler_policy`.
- Two-step approval: open the PR, then publish.

Out:
- Code edits, layout or design changes, new pages, deletions.
- Automatic merges, force pushes, branch protection changes.
- Any change to WordPress capabilities.
- AI-citation tracking. It is registered but off, because it costs model calls.

## The site contract: `seo.manifest.json`

Every UIBuilder site keeps its SEO data as data files, not code, and declares them in a
root-level manifest:

```json
{
  "version": 1,
  "site": { "url": "https://example.com", "defaultBranch": "main" },
  "editable": [
    { "path": "content/seo/routes.json",   "type": "meta" },
    { "path": "content/schema/*.json",     "type": "jsonld" },
    { "path": "content/faq/*.json",        "type": "faq" },
    { "path": "public/llms.txt",           "type": "llms_txt" },
    { "path": "content/seo/crawlers.json", "type": "crawler_policy" }
  ]
}
```

The connector rejects a write to any path the manifest does not match
(`site.file.outside_manifest`, hard-denied). The manifest is read from the default branch at
draft time, never taken from the payload.

## Interface

`core/integrations/site-connector.mjs`:

| Method | WordPress (existing) | Git site (new) |
|---|---|---|
| `health()` | staging reachable | token valid, repo reachable, manifest present |
| `snapshot(target)` | page fields | file contents + blob sha at the default-branch HEAD |
| `createDraft({tenantId, experimentId, changes})` | draft post | branch `bos/<experimentId>`, one commit, PR labelled `businessos` |
| `getDraft(id)` | draft fields | PR state, changed files, preview URL from deployment status |
| `updateOwnedDraft(id, changes)` | update draft | new commit on the same branch |
| `rollbackOwnedDraft(id)` | restore snapshot | close PR, delete branch; after publish, open a revert PR |
| `publish(id)` | hard-denied | squash-merge, only with an approved `site.production.merge` run |

## Capabilities and policy

| Capability | Risk | Behaviour |
|---|---|---|
| `site.git.pr.create` | medium | needs owner approval |
| `site.preview.deploy` | low | automatic after PR (the host builds it) |
| `site.production.merge` | high | separate owner approval, never automatic |
| `site.git.force_push` | — | hard-denied |
| `site.file.outside_manifest` | — | hard-denied |

The global kill switch (`PUT /api/safety`) blocks every git-site write.

## Lifecycle

`AWAITING_APPROVAL → APPROVED → PR_OPEN → PREVIEW_READY → AWAITING_PUBLISH → PUBLISHED →
VERIFIED → MEASURING`

This reuses the existing failure states. The evidence hash from the opportunity is carried
through the whole lifecycle. The post-publish verifier fetches the live URL and checks that
the approved values are served.

## AEO / GEO findings

| Code | Meaning |
|---|---|
| `missing-llms-txt` | `/llms.txt` is absent |
| `invalid-jsonld` | JSON-LD doesn't parse, or lacks `@context` / `@type` |
| `missing-org-schema` | the home page has no Organization/Person/LocalBusiness |
| `missing-faq-schema` | the page has question headings but no FAQPage |
| `missing-article-schema` | a blog post has no Article/BlogPosting |
| `no-answer-first-block` | a question heading isn't followed by a direct 40–60 word answer |
| `ai-crawlers-blocked` | robots.txt blocks AI crawlers the owner's policy allows |
| `missing-sameas-entities` | the Organization/Person schema has no `sameAs` profiles |
| `stale-sitemap-lastmod` | sitemap lastmod is older than 180 days or missing |
| `missing-author-eeat` | an article has no author |

## Validation

`SeoPrePublishValidator` checks each payload type against its own schema. The existing
grounding rules still apply: no invented prices, guarantees or facts that aren't in the
Company Brain. JSON-LD must be an object with a schema.org `@context` and a known `@type`.
`llms.txt` must start with an H1 and stay under 50 KB.

## Tests

- `tests/git-site-connector.selftest.mjs`: a fake GitHub server; covers manifest enforcement and every method.
- `tests/seo-aeo-geo.selftest.mjs`: each new finding code against fixture HTML.
- `tests/site-publish-flow.selftest.mjs`: the full lifecycle. Publish is refused without the
  second approval and while the kill switch is on.
