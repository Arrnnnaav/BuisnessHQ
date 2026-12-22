# Windows desktop acceptance

Use this procedure only for a signed candidate produced from the reviewed commit. It creates human acceptance evidence for one exact installer; it is not a substitute for CI, package verification or Authenticode.

## Required environment

- A newly created or reset Windows machine or virtual machine running an explicitly supported Windows version.
- A second clean machine or VM for the restore drill.
- The signed installer, `desktop-build.json`, published support route, release notes and update/rollback instructions from the same candidate.
- Synthetic business data only. Do not copy an owner's real workspace into the test environment.

Record the full Windows edition, release and OS build from `winver`, plus a short description of how the environment was made clean. A normal developer account with older BusinessOS state is not a clean-machine test.

## Verify the candidate first

1. Compare the installer's SHA-256 with `installerSha256` in `desktop-build.json`.
2. Verify that Windows reports a valid Authenticode signature for both the installer and the installed `BusinessOS.exe`.
3. Verify that the signer shown by Windows is the approved legal publisher. A technically valid but unexpected signer fails acceptance.
4. Confirm the manifest `sourceCommit` is the reviewed CI commit and retain the CI run URL with the release evidence.

PowerShell can display, but not replace human review of, this evidence:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\BusinessOS Setup 0.1.2.exe'
Get-AuthenticodeSignature -LiteralPath '.\BusinessOS Setup 0.1.2.exe' | Format-List Status,SignerCertificate
Get-AuthenticodeSignature -LiteralPath "$env:LOCALAPPDATA\Programs\BusinessOS\BusinessOS.exe" | Format-List Status,SignerCertificate
```

If the installed path differs, locate it through the Windows shortcut properties. Do not approve a different executable merely because the installer was signed.

## Execute the owner journey

Set a receipt check to `true` only after the corresponding result is observed on this candidate:

| Receipt check | Required evidence |
| --- | --- |
| `installedGui` | Install and launch normally; create a synthetic workspace, contact, task, prospect, appointment and approved quote; restart and confirm they remain. |
| `accountAccessAndRecovery` | Sign out/in, change the password, create and store a recovery code, use it once to reset access, and confirm the old password, sessions and recovery code no longer work. |
| `backupRestore` | Create an encrypted `.bos` backup, restore it on the second clean machine, sign in, verify representative records and vault access, and rotate the recovery code. Exercise wrong-password and damaged-archive failures. |
| `upgradePreservedData` | Install the next signed candidate over a populated previous supported version and confirm access, records, backup and core workflow remain correct. |
| `ordinaryUninstallPreservedData` | Uninstall normally, reinstall, and confirm the workspace remains. Test explicit data deletion only in a disposable workspace and record the distinction. |
| `offlineReconnect` | Start and use local work offline; confirm provider-dependent actions explain the outage and recover after reconnect without duplicate writes. |
| `singleInstanceLock` | Attempt a second launch and confirm it cannot create a competing server or data writer. |
| `unexpectedExitRecovery` | Terminate the app during a safe synthetic scenario, reopen it, and confirm the workspace is readable and recovery guidance is accurate. Do not force termination during a real owner write. |
| `highZoomAndKeyboard` | Complete the core journey using keyboard navigation at 100% and high zoom/display scaling; verify focus, labels, dialogs and errors remain usable. |
| `diagnosticsExport` | Export support diagnostics after success and failure cases; confirm it contains useful categories/times but no passwords, tokens, recovery codes or customer record content. |
| `publisherVerified` | Windows shows valid signatures from the approved legal publisher on both the exact installer and installed application. |
| `installedExecutableVerified` | The installed executable is the one delivered by the candidate, launches successfully and has the expected valid signature and product version. |
| `supportAndUpdatePublished` | The advertised support route works and the release notes, manual/signed update steps, rollback and recovery instructions are accessible to the tester. |

Capture pass/fail notes and defect references outside the JSON receipt. Any failure blocks the release. Fixing or rebuilding creates a new installer hash and requires the entire affected acceptance scope to be repeated.

## Receipt format

Create `dist-desktop/desktop-acceptance.json` only after every check passes:

```json
{
  "schemaVersion": 2,
  "installerSha256": "SHA-256 of the exact signed installer",
  "sourceCommit": "40-character reviewed source commit from desktop-build.json",
  "testedAt": "2026-11-26T12:00:00Z",
  "tester": "Named independent tester",
  "windowsVersion": "Windows 11 24H2 build 26100.0000",
  "testEnvironment": "Fresh disposable VM; restored from named clean snapshot",
  "cleanMachine": true,
  "checks": {
    "installedGui": true,
    "accountAccessAndRecovery": true,
    "backupRestore": true,
    "upgradePreservedData": true,
    "ordinaryUninstallPreservedData": true,
    "offlineReconnect": true,
    "singleInstanceLock": true,
    "unexpectedExitRecovery": true,
    "highZoomAndKeyboard": true,
    "diagnosticsExport": true,
    "publisherVerified": true,
    "installedExecutableVerified": true,
    "supportAndUpdatePublished": true
  }
}
```

Run `npm run release:desktop` from the matching clean source revision. A `PASS` means the machine-readable package, signature and receipt conditions agree; the retained test notes, CI evidence and signer review remain part of the release record.
