# Specification: approved scheduled social publishing

**Status:** approved by owner on 27 November 2026

## Objective

Create a local content calendar for Google Business Profile, Facebook Pages, Instagram professional accounts and LinkedIn Pages with text-only or image posts, evidence-backed keyword assistance, exact owner approval, scheduling and provider reconciliation.

## Workflow

1. Owner selects goal, services/products, location, audience and destinations.
2. BusinessOS assembles evidence from verified profile/catalog facts and owner-imported search data.
3. AI proposes network-specific text, keywords, CTA and an image brief; unsupported claims and regulated categories are flagged.
4. Owner may upload an owned image, use text-only, or request a generated draft image. Generated media remains local until approved.
5. Owner reviews the exact per-network text, crop/alt text, media hash, CTA URL and scheduled time.
6. Approval freezes a content revision. The scheduler publishes only that revision when external writes and the destination remain enabled.
7. Provider IDs and states are reconciled before retry; rejection and policy reasons stay visible.

## Provider boundaries

- Google: standard/event/offer posts, supported CTAs, optional public photo URL and provider scheduling; no API product posts.
- Facebook: Page text/photo posts and provider scheduling when the granted Page permissions support it.
- Instagram: eligible professional-account image publishing through media containers; text-only is not represented as an Instagram feed post.
- LinkedIn: organization text/image posts only after vetted API access and Page-role verification.
- A local desktop cannot supply a durable public media URL by itself. Image publishing therefore requires an approved hosted media companion or provider-native upload flow.

## Acceptance

Draft/revision immutability, exact approval, media hashing, accessible calendar UI, timezone-safe scheduling, kill switch, per-provider validation, idempotent claims, uncertain-outcome reconciliation, policy refusals, audit/export/delete and real sandbox/provider acceptance pass before automatic publishing is advertised.

