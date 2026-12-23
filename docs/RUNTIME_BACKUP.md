# Runtime backup and recovery

In the Windows desktop app, a signed-in owner can use **Settings → Encrypted desktop backup**. Choose a password of at least 16 bytes and a new `.bos` filename outside the app data directory. BusinessOS stops its local server, uses the same encrypted full-data-root archive described below, then restarts; sign in again after it reopens. A canceled file dialog does not stop the server. A failed archive attempts to restart it and reports the error. The password is not saved by the app; losing it makes the archive unusable.

The desktop sign-in screen now has **Restore from an encrypted backup** when its local server can start. Enter the archive password, type `RESTORE BUSINESSOS DATA`, choose the `.bos` file, and approve the native confirmation. The archive is authenticated and extracted to a new sibling directory before BusinessOS stops its local server. The app then moves current data into a separate recovery directory, puts the restored data in place, and restarts. If startup fails, it attempts to put the previous data back and restart it. The native success dialog shows where the previous data was kept; retain that directory until sign-in, records, vault credentials and artifacts have been checked. The old data directory contains sensitive material and should later be removed through a reviewed recovery procedure. If damaged local data prevents the server from starting at all, use the offline restore procedure below. A real encrypted-archive test covers restoration and session revocation; a clean-machine installed-app restore drill is still required before customer distribution.

If the app or computer stops during the directory swap, the next launch detects a missing data directory alongside a pre-restore recovery directory and stops with support code `RESTORE_INTERRUPTED`. It does not create a new empty workspace or automatically select a recovery candidate. Preserve the data and recovery directories for assisted recovery; this guard does not replace a tested backup or a clean-machine restore drill.

If the system event log cannot be read or its interrupted final entry cannot be recovered, startup reports `AUDIT_UNREADABLE`. Preserve the data directory and contact support; the startup diagnostic contains only a fixed code and time. Do not delete or edit the log merely to make the app open. Recovery of a partial final entry keeps a copy of the original log and is reported in Activity; corruption earlier in the log requires investigation.

The running application uses JSON storage. `db:backup` is a PostgreSQL utility and does not back up the running application. Use `data:backup` for the actual data directory.

## Backup

1. Stop the API, operator console and every job/process writing to the directory. `--offline` acknowledges this requirement. Backup takes the API's data-root lock and refuses to run while the API owns it; other writers are not detected.
2. Set `BUSINESSOS_BACKUP_PASSWORD` through your secret manager or a private environment, with at least 16 bytes. Do not place it in command arguments, source control or logs. Retain it separately from the backup.
3. Choose a new backup filename outside the data directory:

```powershell
npm run data:backup -- --offline --data-root=D:/BusinessOS/data --file=D:/Backups/businessos-2026-10-12.bos
```

Every regular file under the specified root is included, including `.vault-key`, owner password hashes, provider credentials, tenant state, signing keys, audit logs, pricing SQLite files and artifacts stored there. Symlinks and special files are refused. An operator root outside this directory must be backed up separately. Provider data, repository contents and files stored elsewhere are not included.

The archive is compressed and encrypted with AES-256-GCM, a random salt/nonce and a scrypt-derived key. Existing backup files are never overwritten. Limit: 192 MiB of source content (64 MiB before version 0.1.4, so an older version cannot restore a larger backup) and 10,000 files; the encoded manifest is also limited to 384 MiB, and construction and restoration use memory. The encrypted file can be larger than the source content. This tool supports small stopped workspaces, not coordinated online snapshots of hosted services.

## Restore drill

For an offline drill or operator recovery, restore into a directory that does not exist. Existing directories, even empty ones, are refused:

```powershell
npm run data:restore -- --offline --file=D:/Backups/businessos-2026-10-12.bos --data-root=D:/BusinessOS/restore-check
$env:BUSINESSOS_DATA_ROOT='D:/BusinessOS/restore-check'
npm start
```

The password must be the one used for the backup. Authentication/tag validation, archive size and safe paths are checked before creating the destination. Failed restores remove only the new destination created by that restore. Files receive restrictive POSIX permissions; Windows deployment must separately protect directory ACLs.

Restored owner sessions are cleared so recovery cannot resurrect bearer tokens. External writes are switched off for each restored tenant, even if they were enabled in the backup. Experimental task and customer-sync pairings are removed on restore so old replay counters cannot be reused; task and customer records remain. Sign in again, verify tenant records/artifacts, check that stored vault credentials can be decrypted, and review jobs/approvals before enabling any external writes. An older backup can restore a previously used recovery-code hash; create and save a fresh recovery code after restore. Restoring older credentials cannot undo provider revocation or remote effects; rotate/reconnect as needed.

Record the release, backup timestamp, environment, counts, successful sign-in/data checks and recovery time. A passing synthetic selftest is not a receipt for recovery of a customer deployment. Keep off-site encrypted copies, retention/deletion policy and recovery contacts. A lost password and vault key cannot be recovered by this tool.
