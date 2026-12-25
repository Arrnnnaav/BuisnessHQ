# Run BusinessOS on another Windows laptop

This handoff is for a private, local deployment on a currently serviced Windows 11 x64 laptop. BusinessOS runs its API only on that laptop and stores the workspace under the signed-in Windows user's application-data folder.

## Choose one file

### Fastest: portable executable

Copy these files together to the other laptop:

- `BusinessOS Portable 0.1.5.exe`
- `desktop-build.json`
- `START_HERE.md`

Double-click `BusinessOS Portable 0.1.5.exe`. It does not need an installation wizard or administrator access. The first launch can take longer while the application is unpacked.

The word "portable" describes the executable, not the workspace. Owner data remains in `%APPDATA%\business-os\data` on that laptop so it survives moving or replacing the executable.

### Regular installation

Copy `BusinessOS Setup 0.1.5.exe`, `desktop-build.json` and this guide. Double-click the setup file. It installs for the current Windows user and creates the normal application shortcuts. Ordinary uninstall is configured to preserve the workspace; still create an encrypted backup before uninstalling or upgrading.

### Complete offline pack

`node scripts/make-offline-pack.mjs` puts the setup file, the AI, search and voice models and a double-click install file in one folder of about 4.3 GB. Run it after `npm run build:desktop`. On the other laptop, open the folder and double-click `Install BusinessOS`. It needs no internet. Everything is checked against its SHA-256 while installing.

## Verify the copied file

Open PowerShell in the copied folder:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\BusinessOS Portable 0.1.5.exe'
Get-FileHash -Algorithm SHA256 -LiteralPath '.\BusinessOS Setup 0.1.5.exe'
Get-Content -Raw '.\desktop-build.json'
```

The reported hashes must equal `portableSha256` or `installerSha256` in `desktop-build.json`. Do not run a file whose hash differs.

These private test artifacts are currently unsigned. Windows may show an unknown-publisher warning. Continue only when the files came directly from the reviewed BusinessOS build and the hash matches. A trusted publisher signature is still required before public distribution.

## First-run check

1. Open BusinessOS and create the local owner workspace.
2. Open **Settings**, create a recovery code, and save it somewhere separate from the laptop.
3. Open **Tasks**, add a disposable task, close BusinessOS and open it again.
4. Sign in and confirm the task remains.
5. Open **Settings**, create an encrypted `.bos` backup and keep its password separately.
6. Install the CRM from **Marketplace** only if it is needed. Agent Reach and the other research tools are optional separate tools; ordinary CRM work does not require them.

Device sync is experimental and off by default. Use encrypted backup and restore to move a workspace between laptops until two-machine sync has completed its separate acceptance review.

## Move an existing workspace

On the old laptop, create an encrypted backup from **Settings**. On the new laptop, choose **Restore from an encrypted backup** on the sign-in screen. After restore, sign in, inspect representative contacts, tasks and quotes, then create a new recovery code. Do not copy the live data directory while BusinessOS is running.

## Local verification before copying

From a clean source checkout on the build laptop:

```powershell
npm ci
npm run build:desktop
npm run verify:desktop:local
```

The verification uses temporary synthetic workspaces. It checks package hashes, starts the packaged server, then launches the real portable executable twice. It verifies business setup, a task, CRM and quotation installation, a reviewed prospect, a linked quote, sign-in and record persistence across restart.

## If BusinessOS does not open

- Wait for the first portable extraction to finish, then try once more.
- Confirm no other BusinessOS window is already open.
- Check available disk space and that Windows security did not quarantine the file.
- Recheck the SHA-256 against `desktop-build.json`.
- If an error dialog shows a support code or diagnostic path, retain those details but do not send passwords, recovery codes, `.bos` backup passwords or the workspace data directory through ordinary chat or email.
