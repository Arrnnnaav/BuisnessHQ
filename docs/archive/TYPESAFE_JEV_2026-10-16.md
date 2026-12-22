# Jev in BusinessOS: lead and marketing decisions

Reviewed 16 October 2026 against the [TypeSafe model list](https://docs.typesafe.ai/models), [Jev 1.14 announcement](https://typesafe.ai/blog/jev-1-14), [API reference](https://docs.typesafe.ai/api), [composite scoring pattern](https://docs.typesafe.ai/patterns/composite-scoring), [re-ranking recipe](https://docs.typesafe.ai/cookbooks/rerank_typesafe), and [citation checking recipe](https://docs.typesafe.ai/cookbooks/citation_check).

## Current capability

Jev 1.14.0 is available as `jev-preview`; `jev-latest` currently resolves to stable 1.13.0. Both accept text and return typed Choice, Noul, or Score judgments with probabilities. The new image, bounding-box and 262k context features require danger-zone headers and TypeSafe labels them experimental. 1.14's expected improvement is especially multilingual performance, but TypeSafe still advises testing non-English content. Pin a version during evaluation because aliases move.

Jev judges supplied evidence. It does not discover businesses, browse the web, write ads, generate GBP copy, establish a fact, or guarantee a good marketing result. Use existing connectors to gather evidence and a generative model to draft text; use Jev only where code needs a semantic judgment.

## Product fit, in order

1. **Lead shortlist:** Gather prospects through authorized CRM imports, inbound forms, or a licensed discovery source. Filter exact geography, consent, duplicate domains and existing customers in code. Ask Jev to score each remaining lead for service fit, current need signal, and evidence quality using the prospect's own cited site or inquiry. Show the source and explanation fields from input data, not a model-generated claim. Keep outreach behind owner review.
2. **Marketing opportunity ranking:** Build candidates from Search Console queries, site findings, conversion data, catalog margins and actual leads. Calculate observed demand and cost in code. Score semantic business relevance and likely intent with Jev; combine separate scores and measured metrics with explicit weights. Recommend the top few actions with their source records. Re-score only when evidence changes.
3. **Content checks:** Before a proposed GBP post or site change, verify every claim against a catalog entry or source record. Exact match and business rules come first; Jev can assess whether a source context supports a claim. Uncertain or unsupported claims stay unpublished. Do not use a high confidence value as permission to publish.
4. **Strategy comparison:** Present a small closed set such as local SEO, reactivation, referral, paid search or Meta ads, alongside each option's budget, lead history and business constraints. Ask Jev for separate feasibility and customer-fit judgments. Forecast cost and ROI from actual data only; disclose missing data and let the owner choose.

## Pilot design

Add an optional server-side TypeSafe credential in the existing encrypted vault. Use `POST /v1/systemone` with named JSON `state` and independent typed questions; never send the API key from the browser. Use stable `jev-1.13.0` as the baseline and shadow-test pinned `jev-1.14.0` on the same cases. Create a labeled set of real leads and opportunities covering low evidence, ambiguous fit, local language, bad citations and duplicates. Compare precision at the owner-visible shortlist, false positives, abstentions, latency and spend against current deterministic ranking. Log model ID, input source IDs, question version and decision, excluding sensitive raw text. Roll out only if it improves the user's actual shortlist and remains within budget. If the service fails, retain the existing deterministic order and require review for uncertain actions.

**Current state:** BusinessOS now supports owner-provided TypeSafe keys and on-demand ranking of up to 20 open CRM leads. See [setup](../TYPESAFE_JEV_SETUP.md). The marketing opportunity, content-check, and strategy-comparison uses above remain proposed. No TypeSafe key is bundled with this repository, and no live provider account has been tested here.
