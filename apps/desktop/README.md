# BusinessOS for Windows

The desktop app runs the BusinessOS server and dashboard inside a native Electron window. It uses local JSON storage in the Windows user profile (`%APPDATA%/business-os/data`), even if `BUSINESSOS_STORAGE` is set elsewhere on the machine, and binds the server to a random `127.0.0.1` port for the life of the app. Closing the app stops that server. The installed app does not require Docker or a separate Node installation. External AI, email, ad, and website integrations still need their own accounts and network access.

From the repository root, with Node 24 or newer:

```powershell
npm ci
npm run dev:desktop
```

To create the Windows installer:

```powershell
npm run build:desktop
```

The build places application files in `app.asar`. To check the packaged server from the generated Windows directory without using real workspace data:

```powershell
npm run test:desktop:package
npm run release:desktop
```

The installer is written to `dist-desktop/`. Run `node scripts/verify-desktop-package.mjs` to check that its bytes and packaged application match the current release inputs. It is unsigned unless signing is configured (below). Do not distribute it to customers until it is signed and has a support process and an installed-app backup and restore acceptance receipt. The web and desktop editions use separate data roots by default; they do not synchronize automatically. The local server cannot receive public booking requests, website form submissions or provider webhooks from the internet; those require a hosted companion service. See the [desktop release plan](../../docs/DESKTOP_RELEASE_PLAN.md).

## Signing and automatic updates

`npm run build:desktop` signs when signing is configured and otherwise builds unsigned:

- **Certificate file:** set `CSC_LINK` (path or base64 of the `.pfx`) and `CSC_KEY_PASSWORD`.
- **Azure Artifact Signing:** set `BUSINESSOS_SIGN_PUBLISHER` (must equal the certificate subject CN), `AZURE_SIGNING_ENDPOINT`, `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE`, plus `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET`.

The installed app checks GitHub releases of `Arrnnnaav/BuisnessHQ` 30 seconds after start and every six hours, downloads in the background and asks before restarting. Updates are **off** for unsigned, development and portable builds, because electron-updater can only verify the installer's publisher when the build was signed. Set `BUSINESSOS_DISABLE_UPDATES=1` to turn them off on a machine.

To release an update: raise `version` in `package.json`, build signed, then create a GitHub release tagged `v<version>` and upload `BusinessOS Setup <version>.exe`, its `.blockmap` and `latest.yml` from `dist-desktop/`. The build never publishes by itself.

After signing in, use Settings → Encrypted desktop backup to save a complete `.bos` archive. The app pauses and restarts its local server during the backup. Keep the password separately. The sign-in screen offers restore from an encrypted backup when the local server can start. It stages the archive, swaps the data directory, and attempts rollback if the restored server fails to start. If damaged data prevents the server from starting, follow the [offline recovery procedure](../../docs/RUNTIME_BACKUP.md). An installed-app restore drill has not passed yet.

If the app cannot start, its error dialog shows a support code. When possible it also writes `last-startup-diagnostic.json` in the app's user-data folder. This file contains only the time and a fixed error category, not server output or business records; it replaces the previous startup diagnostic. It does not repair the workspace.
