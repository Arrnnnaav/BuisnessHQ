# BusinessOS chart-led UI review

[Open the standalone HTML](INSIGHTS_UI_REVIEW.html). [Desktop screenshot](INSIGHTS_DESKTOP.png) · [390px screenshot](INSIGHTS_MOBILE.png). HTML SHA256: `B41EF357BBDF0F1898B00A3033F85552BB765F547F985447FE621482E5D2DA22`.

Live local app with one synthetic CRM lead: [desktop](INSIGHTS_LIVE_DESKTOP.png) · [390px phone](INSIGHTS_LIVE_MOBILE.png).

This revision follows the owner's feedback that the first ledger concept was too plain. The [research and data contract](DASHBOARD_RESEARCH_2026-10-17.md) compares India-based and global products using official pages. The revised design places a dated metric strip above one prominent lead trend, a source breakdown and the decisions/tasks that need action.

The HTML is an offline, illustrative review. Its 18 leads, 12 completed tasks and sample sources are invented **only for visual inspection**. The React Home view uses tenant CRM and task records, shows the comparison period, and provides setup/no-data states. It does not use shared demo metrics, claim revenue, or infer SEO ranking and advertising return.

Visual direction: soft mineral canvas (`#f3f6f6`), ink (`#17303a`), white metric strip, one deep-ink trend panel with aqua current bars (`#71ded3`) and muted prior bars (`#66868c`). Type stays on the installed system font for a fast desktop launch. The chart is the one memorable surface; other regions stay quiet. At 390px the four metrics form a two-by-two strip and chart/source/action regions stack. Motion is limited to action feedback and respects reduced-motion settings.

Local review: the HTML rendered at 1440px and 390px with no console errors or horizontal overflow. The live React Home was checked with a fresh isolated owner, CRM disabled, then CRM enabled with a synthetic lead. Its chart and source bar reflected that record. Browser UI checks do not replace provider acceptance or the Windows installer check.
