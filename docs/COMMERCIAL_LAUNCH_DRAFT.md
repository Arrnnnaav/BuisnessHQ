# BusinessOS 0.1 commercial launch — draft for owner review

Status: **draft, 2026-11-19.** Recommendations below are defaults to accept or change. Items marked **OWNER** need a value only the owner can supply. Nothing here is published, and the release gate (`npm run release:desktop`) stays blocked until signing and clean-machine acceptance pass.

## Decisions recorded

| Decision | Choice | Effect |
| --- | --- | --- |
| Device sync | **Excluded from 0.1.** Stays off by default and is not part of the offer. | No independent protocol review or two-installed-app test needed for this release. Do not mention sync in sales or release copy. |
| Code signing | **PFX certificate** through Windows CI. | The local, untracked workflow defines a manual main-branch signing path using repository secrets `WIN_CSC_LINK` (base64 of the `.pfx`, or a URL to it) and `WIN_CSC_KEY_PASSWORD`. It builds and checks a signed acceptance candidate; it does not publish a release or prove the publisher identity. This workflow and the certificate have not been verified in GitHub Actions. A certificate that cannot be exported to a PFX needs a different signing step. |

## Supported Windows versions (recommended)

- Recommended initial target: a currently serviced Windows 11 release, 64-bit (x64), after clean-machine acceptance.
- Windows 10 22H2: **owner decision pending**. Microsoft ended standard support on October 14, 2025. Eligible devices can receive security updates through Extended Security Updates (ESU); eligibility and coverage vary. A Windows 10 compatibility test would not mean Microsoft standard support has resumed. See [Microsoft's Windows 10 release information](https://learn.microsoft.com/windows/release-health/release-information) and [ESU guidance](https://learn.microsoft.com/en-us/windows/whats-new/extended-security-updates).
- Not supported: 32-bit Windows, Windows on ARM (the build is x64 only and not tested under emulation), Windows 7/8.x (unsupported by Electron), Windows Server.

Recheck Microsoft's servicing status for the actual Windows edition and version at launch. BusinessOS acceptance must cover every version offered, on a clean account, before it is listed.

## Distribution and updates (recommended)

- **Channel:** direct download of the signed installer from the owner's website, linked from the purchase confirmation. Publish the SHA-256 next to the link.
- **Updates:** manual. The app has no auto-updater; Settings already shows the installed version and a manual-update notice. Each release gets release notes and a download link sent to customers. Installing a newer version over an older one keeps `%APPDATA%/business-os/data`, which acceptance must confirm.
- **Rollback:** customers reinstall the previous signed installer; their data folder is kept. Before any version that changes data formats, tell customers to make an encrypted backup first (Settings → Encrypted desktop backup).
- Keep every released installer and its `desktop-build.json` from the CI artifact; CI artifacts expire after 30 days.

## Support contact

- **OWNER:** support email address: `________________`
- **OWNER:** support web page (optional): `________________`
- Recommended response promise: within 2 business days. Ask customers for the support export from Activity (it excludes message content and credentials) rather than their data folder or backup file.
- Not yet shown inside the app. Once the address is chosen, add it to Settings and the release notes.

## Pricing and terms

- **OWNER:** model — one-time licence per computer, or a yearly licence with updates: `________________`
- **OWNER:** price and currency: `________________`
- **OWNER:** refund window (recommended: 14 days, no questions): `________________`
- **OWNER:** how purchases are fulfilled (payment provider, how the download link is delivered): `________________`
- The app has no licence-key check. A paid download link is the only control; decide whether that is acceptable for 0.1.

### What the 0.1 offer includes

Local, single-owner workspace on one Windows computer: business profile and facts, catalog and pricing recommendations, tasks and approvals, CRM contacts, leads, appointments, projects and quotes, research imports reviewed by the owner, read-only website/SEO analysis, encrypted backup and restore.

### What it must not claim

- Device sync or multi-computer use.
- Public booking pages, website form intake, inbound email or WhatsApp webhooks, or remote customer access. These need a hosted HTTPS companion that does not exist yet.
- Automatic ad changes or unreviewed automation.
- Provider features (email, Google Business Profile, AI providers, Agent Reach search) work only with the customer's own accounts and are not guaranteed until tested with real accounts.

### Draft terms summary (for a lawyer to review, not legal advice)

- Licence for one owner on the stated number of computers.
- Data stays on the customer's computer; the customer is responsible for backups. The publisher does not receive workspace data unless the customer sends a support export.
- External services are the customer's own accounts and subject to those providers' terms.
- Software provided as is, with the refund window above.

## Release notes skeleton (0.1.0)

- Windows versions and editions: `<choose after clean-machine acceptance and servicing review>`.
- Includes: the offer list above.
- Known limits: the "must not claim" list above; catalog import needs CSV.
- Installer SHA-256: `<from the signed CI artifact>`.
- Support: `<support email>`.
