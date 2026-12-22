# Workflow knowledge market review

Reviewed 2026-10-17 for the general small-business BusinessOS product. This is a public-page and local-code review, not a trial of paid accounts or proof of competitor backend behavior.

## Method and evidence boundary

I used [REA 6.5.0](https://github.com/morluto/rea) `capture-browser-scenario` in its owned, clean Chrome launch mode with a 700–1000 ms settling step and final accessibility and URL capture. This mode follows REA's [browser scenario contract](https://github.com/morluto/rea/blob/main/docs/browser-scenario-contract.md). Each capture completed, and REA reported `terminated-owned-process` cleanup. No accounts were created, no authenticated applications were inspected, and no browser actions were taken beyond loading the public pages. The accessibility hashes below make the exact observations identifiable; public pages may change.

| Site | Final page | Accessibility SHA-256 |
|---|---|---|
| GodHands | [godhands.ai](https://godhands.ai/) | `3d7d3ede3ffda36c201bb6b1b540f2ac33a3a46b8a0ad58b802409a2cb0b4874` |
| Scribe | [scribe.com](https://scribe.com/) | `dafded277975995a5925d08abaca542164221999e0d927c7c6fda3f2cd3a8a15` |
| Tango | [tango.ai](https://www.tango.ai/) | `dccfe6878d4a3af3095b8a33283539700a3f6f2ef85a7cbe59790637a3c76176` |
| Guidde | [guidde.com](https://www.guidde.com/) | `a6dcbd4c42fa8f4aa39f98dbab268416c4a788f96ae33832e3f74be8648ffa5e` |
| Glean | [Glean enterprise search](https://www.glean.com/enterprise-search) | `3f9e961f0ac540e1db4311a3103856ca33cc814760e5879283e30b920a2973bd` |
| Moveworks | [moveworks.com](https://www.moveworks.com/) | `98139df2e21e3a689994b122127bb1a629e2674341f5c4da09954c9091a11e8a` |

REA captures establish what these pages rendered in the clean browser. Statements about effectiveness, integrations, security certifications, usage, or agent autonomy are **vendor claims** unless independently accepted. REA's [passive website documentation](https://github.com/morluto/rea/blob/main/docs/browser-observation.md) also explains why page observation cannot establish private backend implementation.

## What the companies present

| Company | Public product story | BusinessOS implication |
|---|---|---|
| [GodHands](https://godhands.ai/) | Desktop app learns workflows across web, desktop, and internal tools; turns observed steps and decisions into cited playbooks, knowledge answers, and eventual agents. Its page describes app allowlists, on-device sensitive-data removal, retention controls, audit visibility, and private deployment. | Source-linked procedures and owner review are useful. Continuous observation of all staff apps is a separate, high-trust enterprise product. Its homepage simultaneously describes future action and labels AI agents read-only in the security section, so action availability needs direct vendor confirmation. |
| [Scribe](https://scribe.com/) | Captures work into procedures for people and AI tools, and markets workflow bottleneck analysis. Its [SOP description](https://get.scribehow.com/lp-2-sop/) shows deliberate start-and-stop recording and guide sharing. | The smallest useful capture is an explicit owner session around one task; recommendations should be tied to measured time and errors. |
| [Tango](https://www.tango.ai/) | Start recording, perform a web workflow, then share a guide with screenshots and descriptions; guidance can be linked, embedded, or exported. | A clear record → review → reuse flow is easier for a small-business owner than a broad agent configuration screen. |
| [Guidde](https://www.guidde.com/) | Builds editable video and written instruction from browser or desktop capture; the [desktop guide](https://help.guidde.com/en/articles/9760354-desktop-application) details window selection and pause/finish controls. | Video is useful for training, but expensive and unnecessary for the first BusinessOS workflow feature. Keep it a later export format. |
| [Glean](https://www.glean.com/enterprise-search) | Cross-app search, cited answers, connectors, knowledge graph, and permission-aware retrieval. Its [connector documentation](https://docs.glean.com/connectors/connectors-power-glean) describes source permission mirroring and separate action tools. | Company Brain needs a stronger source/permission model before it can safely ingest arbitrary business apps. Separate read context from write tools. |
| [Moveworks](https://www.moveworks.com/) | One employee assistant for search and governed action across enterprise systems, with a marketplace and many integrations. | A broad enterprise front door is not a first-release target for BusinessOS. The relevant lesson is measurable completed outcomes with permissions and handoff. |

These are adjacent products, not identical substitutes. Scribe, Tango, and Guidde emphasize knowledge capture and training. Glean and Moveworks emphasize enterprise retrieval/action. GodHands tries to connect observation, knowledge, and execution. BusinessOS's buyer and existing website/CRM/GBP/SEO focus are different.

## BusinessOS baseline from the current code

- `core/company_brain/engine.mjs` already stores facts, policies, procedures, decisions, evidence, source, validity, conflicts, and skills. `apps/server.mjs` exposes owner-authenticated `/api/brain` and indexes records for retrieval. It has **no automatic cross-app observation or procedure extraction**.
- `core/guide/pointai/` contains privacy-aware element sanitization and reusable guide resolution. The external guide contract still needs a browser bridge for authenticated cross-origin pages. PointAI guides the user; it does not execute a captured workflow.
- `core/runtime/workflow-engine.mjs` persists proposals, evidence, approvals, and one-time execution claims. `core/runtime/policy-engine.mjs` gates action risk. These should remain the route for any future playbook execution.
- The Company Brain dashboard previously exposed only adding facts. This review adds an owner form for facts, procedures, and rules, with a source reference and multiline steps. Records continue through the existing API, storage, and retrieval path. This is manual knowledge capture, **not** automatic recording.
- Existing [release risks](LAUNCH_RISKS_2026-10-17.md) still block a general hosted launch. A workflow recorder must not be used to imply those gaps are solved.

## What to build next, in order

1. **Owner-reviewed playbooks for three repeatable jobs.** Start with lead intake and follow-up, GBP post review, and website change approval. Provide a template with trigger, steps, decision points, exceptions, source, owner, last-verified date, and expected outcome. Reuse Company Brain procedure records; expose version and review state without inventing an unrelated knowledge store. Acceptance: owner can create, edit, inspect, and retire each playbook; retrieval never presents retired instructions as current.
2. **Deliberate capture inside BusinessOS.** Capture only workflow events the application already generates (proposal, edit, approval, result), with an explicit start/stop or opt-in for a single named workflow. Draft a procedure from event labels and evidence references, then require owner verification. Acceptance: replayed event sequence produces a draft with source links; secrets and message bodies do not enter the capture; deleting a draft removes it from retrieval.
3. **Grounded answers and freshness.** Show which verified records support an answer, their last review dates, and conflicting/expired status. Prevent a generated answer from treating an uncited capture draft as a verified business rule. Acceptance: conflicting procedures return a review request, and stale sources are visible to the owner.
4. **Shadow-mode automation.** For the three jobs, run the playbook as a preview through existing policy and workflow gates. Compare proposed vs actual outcome, record misses, then allow a narrowly scoped external action only after connector-specific acceptance. Acceptance: no write occurs in shadow mode; a revoked permission or kill switch blocks execution even after approval.
5. **Cross-app capture only after customer demand.** If owners need it, build a browser/desktop recorder with per-app allowlists, visible recording controls, on-device redaction, retention/deletion, source permissions, and third-party consent review. That is a separate product and security project. Never infer it from PointAI's current DOM helper.

## Positioning and approach change

BusinessOS can stand out by turning a verified company procedure into a measurable **customer-growth outcome**: a lead gets a timely response, a GBP post is published with owner policy, or a site change is approved and verified. Show source, proposed action, approval, result, and change in a simple owner timeline. For small businesses, this is more concrete than a general employee-knowledge platform.

The current approach should make Company Brain the authoritative, reviewed source for business claims; use PointAI for guided setup; use the WorkflowEngine for approvals and exact execution; and show outcome evidence beside each playbook. Do not route broad computer-use agents around these boundaries. The first implementation in this review is the manual procedure entry UI, which uses the existing Brain data model without adding a new dependency or service.
