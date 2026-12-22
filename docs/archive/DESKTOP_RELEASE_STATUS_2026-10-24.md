# BusinessOS desktop release status — 2026-10-24

## Current result

The Windows desktop product builds and its packaged local server starts. `npm test`, desktop lifecycle and release tests, lint, dashboard build, packaged-server smoke, and the full npm dependency audit pass. The built installer uses Electron 44.9.3. `npm run release:desktop` is **BLOCKED**; do not distribute this review build.

Current artifact: `dist-desktop/BusinessOS Setup 0.1.0.exe`. SHA-256: `c76c6a4740a8699ceb4ce7f6e8aa52d2c11fcb0dbcf428aeb9e5950bd5b14fac`. Its `desktop-build.json` manifest verifies the release input files, the installer hash and the packaged application hash. The standalone package integrity check passes; Windows CI is configured to run it after each desktop build. The Windows signature status is `NotSigned`. The desktop sign-in screen offers staged encrypted-backup restore; its real-archive, session-revocation and rollback tests pass, while installed-GUI acceptance remains open.

## Remaining work, in release order

| Priority | Work | Current boundary / evidence needed |
| --- | --- | --- |
| 1 | Review and freeze a named source revision | The checkout contains extensive earlier uncommitted work. Record a reviewed commit and build it in Windows CI; the new package integrity step has only been run locally so far. |
| 1 | Sign the final installer | A publisher code-signing certificate and signing workflow are needed. Windows must report `Valid` for the exact file offered to buyers. Re-signing changes the installer hash. |
| 1 | Complete installed-app acceptance | On a clean supported Windows account, install the signed file and verify GUI navigation, sign-in, the new staged backup restore, update preservation, uninstall data behavior, offline start, recovery and high-DPI/keyboard use. Record tester, date and outcomes in `dist-desktop/desktop-acceptance.json` for the final hash. Do not fill fields from unit tests. |
| 1 | Publish buyer operations | Choose a supported Windows range, distribution/update channel, support contact, release notes, sales and cancellation terms, and a manual or signed update/rollback process. |
| 1 | Scope the first offer honestly | Desktop-local CRM, tasks, quotes, SEO audits and owner-approved workflows work locally. Public booking, website forms and inbound provider webhooks need a separately hosted HTTPS companion and must not be sold as desktop-only capabilities. Preview ad writes and unaccepted automation stay unavailable. |
| 2 | Accept live provider connections included in the offer | Use owner-controlled test accounts to verify OAuth, scope, token expiry/revocation, outage handling and real email/GBP/site flows. The signed Resend webhook has synthetic full-server tests, but no real provider delivery acceptance. |
| 2 | Finish independent security review | Strix's latest focused run ended with provider guardrail/turn-limit gaps, so it is not a clean verdict. The npm audit is clear. Repeat adversarial testing with a provider that permits the authorized scope and triage evidence. |
| Later, if hosted access is part of the offer | Operate a hosted service | The hosted `release:production` gate is blocked on consent, operator credentials, AI/provider acceptance, TLS, backup/restore, and production-stage plugins. Hosted identity, multi-process storage, billing and public endpoint acceptance remain separate work. |

The next code work after the signed desktop launch is a tested update/rollback mechanism and a hosted companion contract if public inbound features are in scope. Neither is represented by the unsigned review installer.
