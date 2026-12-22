# Windows desktop release plan

Product direction confirmed 2026-10-18: distribute BusinessOS as a Windows desktop app for an owner operating one local workspace. The packaged Electron app starts a local API on a random `127.0.0.1` port and stores its authoritative data under the current Windows user's app-data directory. It does not need a hosted multi-tenant PostgreSQL service for this release. The single-process JSON lock, safe shutdown and complete-data-root backup still matter.

## First public offer

Include owner-managed business facts, catalog/pricing recommendations, tasks and approvals, manual CRM contacts/leads/appointments/projects/quotes, and read-only website/SEO analysis that works with the owner's chosen external accounts. Label provider-dependent apps according to their actual acceptance evidence. Keep ad writes and unaccepted automation unavailable. The desktop app can call outbound HTTPS services with owner-controlled credentials; those services require live acceptance before being advertised as reliable.

Catalog imports on desktop currently require CSV: owners must save Excel files as CSV first. Imports show additions and changes for review, and reject a review if the local workbook or selected file changes before applying. Native Excel import and export require a packaged implementation and acceptance testing before they can be offered. CSV exports are unencrypted and spreadsheet formulas are neutralized.

The separate PostgreSQL CLI backup and restore commands are disabled: their implementation is unfinished, does not implement tenant filtering, and has not been validated for recovery. This does not disable the desktop app's Settings backup flow. PostgreSQL deployments need a separately verified backup and recovery procedure until these commands are replaced and tested against a real database.

Do not promise public booking, website form intake, inbound email/WhatsApp webhooks or remote customer access from the desktop-only installation. Its `127.0.0.1` URL is visible only on that computer. These flows need a separately hosted HTTPS endpoint, authentication, shared abuse controls, event delivery and a tested sync/queue contract to the desktop before they can be sold. The CRM UI now hides the unshareable booking link and explains the inbound limitation on local origins.

## Release gates in order

1. **Product truth:** mark the exact desktop-capable feature set and provider prerequisites in the marketplace, onboarding, website and installer copy. Remove or label any claim that a local desktop installation receives remote customer requests.
2. **Data safety:** Settings creates an encrypted complete-data-root backup while the app pauses its local server and restarts it afterward. The sign-in screen now restores an archive through a staged swap and keeps the previous local data for recovery. Run that flow on a second clean Windows machine with the installed build, including sign-in, vault decryption, artifacts and recovery-code rotation. Record recovery time. Test upgrade and rollback without changing or losing `%APPDATA%/business-os/data`.
3. **Package integrity:** build from a named, reviewed source revision in Windows CI. Sign the installer and updates with the publisher's certificate; verify the signature and installed publisher identity on a clean Windows account. The current installer is unsigned.
4. **Install and update:** choose a signed update channel or a documented manual update process with version notices, release notes, data migration checks and rollback. Complete clean install, reinstall, upgrade and uninstall checks. Uninstall must not silently erase owner data. The build configuration explicitly disables automatic app-data deletion on ordinary uninstall, and release preflight requires that setting; the installer also supports an explicit `--delete-app-data` uninstaller option. Configuration validation does not replace a clean-machine uninstall test.
5. **Operational acceptance:** test supported Windows versions, offline start, reconnect, locked/second instance, unexpected server exit, keyboard navigation, 100% and high-DPI display, and a customer-sized workspace. Run the full tests, packaged-server smoke, dependency review and a GUI walkthrough against the exact release artifact.
6. **Commercial readiness:** publish support/contact, scope, pricing and cancellation terms and choose how desktop licenses or purchases will be fulfilled. A hosted subscription payment system is only necessary if that is the chosen sales model. Verify any external provider feature with test accounts before including it in the offer.

Run `npm run release:desktop` from the repository root. `npm run build:desktop` records a `dist-desktop/desktop-build.json` manifest with a digest of packaged source inputs, the lockfile, the installer and the packaged ASAR, plus the Git revision and whether the checkout and packaged nongenerated inputs were clean and tracked. The release gate compares these to the current checkout and blocks a dirty or mismatched revision and an old installer after any covered source or dependency change. A clean checkout and local manifest do not prove human review or independently attest the build; obtain that evidence from the reviewed CI run. The gate also checks the current-version package files, valid Windows Authenticode signatures on the installer and unpacked application executable, and a schema 2 acceptance receipt tied to the installer SHA-256 and packaged source commit. The automated signature status does not verify that the signer is the intended publisher or that the installed executable matches the unpacked one; verify both on a clean machine. Follow [Windows desktop acceptance](DESKTOP_ACCEPTANCE.md) and create `dist-desktop/desktop-acceptance.json` only after every named check has passed. A field set to true is a human attestation, not an automated test. Rebuilding changes the hash and invalidates the receipt.

The existing `release:production` preflight checks hosted pilot attestations such as TLS and an operator token. It is **not** a desktop release approval. A passing local test suite is separate evidence, not permission to distribute the installer.

## Current owner decisions

Decided 2026-11-19: device sync is **excluded** from 0.1 and stays off by default; signing uses a **PFX certificate** in Windows CI (`WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` secrets). Distribution, updates, supported Windows versions, support and pricing are drafted in `docs/COMMERCIAL_LAUNCH_DRAFT.md` for owner review.

- Publisher identity and the PFX certificate itself.
- Support contact, price, licence model, refund window and purchase fulfilment (blanks in the commercial draft).
- Which outbound integrations belong in the first supported offer; provider accounts for their acceptance.
- Whether public booking and website intake are part of a later hosted companion service.
