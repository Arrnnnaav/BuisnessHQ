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

The installer is written to `dist-desktop/`. Run `node scripts/verify-desktop-package.mjs` to check that its bytes and packaged application match the current release inputs. It is currently unsigned. Do not distribute it to customers until the publisher has a code-signing certificate, an update and support process, and an installed-app backup and restore acceptance receipt. The web and desktop editions use separate data roots by default; they do not synchronize automatically. The local server cannot receive public booking requests, website form submissions or provider webhooks from the internet; those require a hosted companion service. See the [desktop release plan](../../docs/DESKTOP_RELEASE_PLAN.md).

After signing in, use Settings → Encrypted desktop backup to save a complete `.bos` archive. The app pauses and restarts its local server during the backup. Keep the password separately. The sign-in screen offers restore from an encrypted backup when the local server can start. It stages the archive, swaps the data directory, and attempts rollback if the restored server fails to start. If damaged data prevents the server from starting, follow the [offline recovery procedure](../../docs/RUNTIME_BACKUP.md). An installed-app restore drill has not passed yet.

If the app cannot start, its error dialog shows a support code. When possible it also writes `last-startup-diagnostic.json` in the app's user-data folder. This file contains only the time and a fixed error category, not server output or business records; it replaces the previous startup diagnostic. It does not repair the workspace.
