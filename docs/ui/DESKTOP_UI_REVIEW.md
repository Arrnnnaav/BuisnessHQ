# BusinessOS desktop UI review

Superseded by the [chart-led insights review](INSIGHTS_UI_REVIEW.html) after competitor research and owner feedback. This file remains as the earlier comparison record.

This is a standalone, offline visual prototype for the BusinessOS desktop app. Open [DESKTOP_UI_REVIEW.html](DESKTOP_UI_REVIEW.html) in a browser. Its records are labeled sample data; no account, provider, approval or publishing action is connected.

Screenshots: [A at desktop](DAILY_LEDGER.png), [A at 390px](DAILY_LEDGER_MOBILE.png), [B at desktop](FOCUS_CANVAS.png). HTML SHA256: `6E9885763789DDE13790D1CF4E1273E6AF6250D03F5991B14B7E51AF5D0BB47F`.

## Design read

Audience: a small business owner who wants to know what needs a decision, what work remains and whether the business foundation is ready. The first screen should act as a daily operations desk rather than a marketing analytics dashboard. Density 6/10, motion 2/10 and visual variance 4/10 keep the view useful and calm.

UIBuilder input: `brain/preferences.md`, `brain/playbooks/taste-core.md`, `brain/playbooks/premium-bar.md`, and the paired HTML/Markdown G2 review format. The harness's website gates do not certify this desktop app. The independent concepts were reviewed against the current `HomePage.jsx`, `AppShell.jsx` and navigation registry, then the near-duplicate ideas were separated into two layout treatments.

## Compare the directions

| Direction | Composition | Signature | Tradeoff |
|---|---|---|---|
| A · Daily ledger | Persistent 252px navigation, dominant review/task column, narrow health/activity rail | A continuous ruled work ledger with a teal review spine | Familiar and easy to scan; less distinctive at first glance |
| B · Focus canvas | Narrow dark navigation, full-width decision surface, tasks below, health/activity side by side | The pending decision becomes the central canvas | Stronger focus; the narrower navigation needs validation with new owners |

Both use the same information and the existing product vocabulary. Concept A is the recommended implementation baseline because the persistent named navigation helps nontechnical owners find features. Concept B is the useful comparison for owners who value a quieter, wider workspace.

## What is represented

- Home shows awaiting-approval workflows and open tasks, matching the current API-backed page. Review actions lead to Needs You; tasks lead to Tasks. The prototype opens an explanatory dialog instead of navigating.
- Business health reflects business profile completeness, verified Company Brain facts and AI route readiness. Recent activity comes from audit history.
- The concept and sample/empty-state switches are local review controls outside the product UI.
- No traffic, revenue, rankings, installed apps or automatic external actions are asserted by the sample.

## Review checks

Compare both directions at 1440px and 390px. Use Tab to reach concept controls, rows, Help and the dialog. Use Escape to dismiss the dialog. Confirm the empty state is useful, text does not overflow, and reduced motion removes the transition. The next product step is to map the selected direction into the existing React components and test it with real workspace data; an HTML review is not a release gate.

Local review on 2026-10-17: UIBuilder harness health passed 56 checks; task bootstrap reported no required missing items. In Chromium, both concepts and the empty state rendered at desktop and 390px, the 390px document had no horizontal overflow, the review dialog opened and closed with Escape, and the final page had zero console errors. These checks cover this standalone prototype, not the product's release gate.
