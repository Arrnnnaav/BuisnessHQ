# BusinessOS system design audit — 2026-10-17

Scope: the current BusinessOS codebase. This review checks system design, computer networking (CN), operating systems (OS), database consistency (DBMS), and algorithmic costs (DSA). Local tests establish behavior under their fixtures; they do not establish live-provider or hosted acceptance.

| Area | Finding and change | Remaining acceptance work |
|---|---|---|
| CN: owner-directed requests | WordPress staging and public website fetches now reject private, loopback, link-local and rebinding DNS targets at the connection boundary. WordPress rejects redirects and caps JSON replies at 1 MB. | Enforce a hosted egress firewall as another boundary, review the new guarded-fetch dependency during upgrades, and test with a live staging site. |
| CN: response limits | The website auditor stops at 5 MB while streaming instead of reading a whole page first. | Apply the same bounded-read review to other external response parsers before multi-tenant hosting. |
| OS: process coordination | A crash during data-root lock recovery could leave a guard that blocked later starts. Dead-process guards are now reclaimed; incomplete guards are reclaimed after 60 seconds. | Exercise crash/restart on the deployment OS. A reused PID remains a fail-closed manual-inspection case. |
| DBMS: restore atomicity | Restore previously exposed a partly populated destination. It now validates and writes into a sibling staging directory, then publishes it after completion. | Stop all writers for a restore and perform a real-machine drill. Node has no portable no-replace directory rename, leaving a narrow race with a concurrently created empty destination. |
| DBMS: runtime model | JSON stores use atomic snapshots and a single data-root process lock. This is a one-writer design, not a hosted multi-process database. | Before general hosted launch, implement and test a production database runtime with transactional tenant isolation, concurrency, migrations, backup and recovery. |
| DSA: site crawl | Duplicate URL checks scanned a growing queue and one malformed link could mark a fetched page as failed. The crawl now uses a set, ignores malformed links, and considers at most 250 unique URLs for a 25-page audit. | Use a budgeted crawler with deliberate prioritization for larger sites; the current first-seen cap can miss later pages. |
| DSA: CRM imports | Customer-work import paths repeatedly filter the full in-memory record set inside row loops. The 10,000-record workspace cap bounds this but large imports still grow toward quadratic work. | Count records once per import and use lookup sets/maps after profiling a realistic large import. |
| System design: scheduled work | Google Business posting runs from an in-process timer. The code explicitly assumes one always-on server. | Move due work to a durable queue before multiple replicas or scheduled hosted jobs, with lease and idempotency tests. |

Release boundary: staging preflight and local tests are separate from pilot and production gates. The launch risk register and release readiness document track the remaining provider, HTTPS, backup, billing and signed-installer acceptance.
