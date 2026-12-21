# Encrypted diary preview

Run `npm run start:private` and visit http://127.0.0.1:3100. Use synthetic entries and a disposable password. The preview uses this browser profile’s IndexedDB only. It never starts Firebase. Clearing site data or closing a private profile can erase this copy.

The standard app and production builds use the encrypted editor. The default deploy command only updates Hosting. Use **Privacy & backups** in the diary itself. The pre-migration tools cannot read the original collection under final access rules. Production migration is a separate owner-run workflow.

## Monthly Google Drive backups

1. As the verified diary owner, open **Privacy & backups → Set up monthly backups** on a computer. Create a private standalone Google Apps Script with the same account. Show the manifest under Project Settings, then use the two copy buttons to replace and save `appsscript.json` and `Code.gs`. The code is customized for this vault. Keep the project private and never publish it as a web app.
2. Run **install** in the script editor and review Google's permissions. The script installs a [time-driven trigger](https://developers.google.com/apps-script/guides/triggers/installable) and makes its first encrypted copy. Return to the diary and choose **Check status**. Confirm the date and download the first file from **My Drive → Private Diary**. Run **Verify backup** privately with the password or recovery key. The scheduler can check the encrypted format, revision, minimum entry count and uploaded checksum. Only your unlocked browser can check that the contents decrypt.
3. The trigger runs on the first of the month around 3 am in the setup time zone, even if your computer is off. It keeps one file per month, the latest 12 successful monthly files plus the first successful file of each year. It only moves expired, unchanged scheduled files in its private folder to Trash after confirming this month's copy. Manual and local files are separate. A manual backup never delays a scheduled run.
4. Apps Script sends [trigger failure notices](https://developers.google.com/apps-script/guides/triggers/installable#errors_in_triggers). The diary shows the last successful monthly copy and warns if overdue. If a run fails, check the original project's trigger, permissions and Drive space, then run **install** again in that project. This retries the current month and reuses an existing successful copy. A missed run can leave more than a month between backups. Run **stop** to pause without deleting files. Run **install** to resume.

The script uses [Google OAuth and Firestore IAM](https://firebase.google.com/docs/firestore/use-rest-api#authentication_and_authorization) under your account. This permission can cover other databases you administer. The code reads only the specified vault and its active archive, plus its own status. Its only database write is to `vaults/{uid}/backupStatus/monthly`. The diary client has owner-only read access there. The script uses per-file Drive access, checks the owner email and uses Google-managed authorization. Never put the master password or recovery key in the script. Existing installations are independent of Hosting updates.

No Firebase plan upgrade is required. Normal [Firestore limits](https://firebase.google.com/pricing), [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas) and Drive storage limits apply. Keep a separate offline copy.

## Manual Google Drive backup

1. In the signed-in diary, wait for **Saved**. Open **Privacy & backups** and select **Back up now** under **Google Drive**. Use the same Google account if prompted. The preview and emulator have no Drive connection.
2. Wait for **Backup verified**. The app reads the saved encrypted diary from Firestore, checks it matches the open revision and verifies every entry on your device. It creates a new timestamped `.enc` file in My Drive, then checks the size and SHA-256 checksum or compares the downloaded bytes if no checksum is available. **View in Drive** opens the new file. If interrupted, a file may exist without verification.
3. To test recovery, download the file from Drive and run **Verify backup** with the password used at backup time or the recovery key. A later edit or password change will cause a comparison with the current diary to report a difference. Keep the recovery key separate and keep an independent copy.

The Firebase project needs the Google Drive API enabled. The manual action requests [per-file access](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) only when you press the button. It creates an independent copy without listing, overwriting or deleting earlier files. The file format and visible metadata are the same as for local downloads. Each manual backup reads the full saved diary and uses Drive storage.

## Owner-only backup before migration

Run `npm run start:backup` and open http://localhost:3102/ on your own trusted computer. This standalone build uses the real diary project. It has no editor, migration, upload or Firestore write controls. The server serves only compiled assets on loopback. Google sign-in uses [in-memory authentication](https://firebase.google.com/docs/auth/web/auth-state-persistence) and [Firestore Lite](https://firebase.google.com/docs/firestore/solutions/firestore-lite) reads the full `days` collection directly in the browser. The creation and verification actions each perform a complete read. Firestore read charges may apply.

1. Wait for pending changes to save. Close the live editor on all devices. Keep it closed until verification finishes.
2. Sign in with the diary owner's Google account. Set a unique master password and keep it safe. Download the recovery key and move it somewhere secure, away from your backup files. Confirm it by selecting the saved file.
3. Choose **Read diary and create encrypted backup**. Download the `.enc` file. Make a second copy on a different device or drive.
4. Select the downloaded backup, enter its master password and select its recovery file. Choose **Restore twice and compare**. Each method restores independently to a fresh temporary IndexedDB database. Only ciphertext is stored. Temporary databases are removed on completion. The browser compares every ID and exact content string with a new source read.
5. Wait for **Backup verified**, then finish and sign out. You can independently check the other copy by signing in again and selecting **Verify an existing backup**. Keep both copies and the recovery secret private. Do not share the files, credentials, screenshots, logs or counts in chat.

This verifies a point in time. It does not freeze writes, migrate entries or encrypt the live database. Any changes after the comparison require a fresh backup before migration. A mismatch, unknown record format, incomplete read, or unsuccessful restore means stop and retain all originals. The workflow exposes no delete or cutover step.

## Owner-run migration

The backup tool and migration tool have different permissions. Use only the read-only backup tool until the temporary rules have been approved, deployed and checked. The local migration page is separate from Hosting. Never enter real credentials or records in the emulator.

1. Run `npm run test:migration` with Java and the Firebase CLI available. It uses a dedicated `demo-diary-migration` emulator and synthetic entries. Check the production rules release before changing it. The temporary rules in `firebase.migration.json` replace all Firestore client permissions. Unlisted collections and deletes are blocked. Existing Google owner reads and edits of `days` continue until the migration marker is created.
2. After the temporary rules are live, run `npm run start:migration` on the owner's trusted machine. Visit http://localhost:3103/. The owner alone should select files and enter credentials. Check that writes have settled, all old editors are closed and there is a second encrypted backup. Do not reopen the legacy editor until cutover is complete.
3. **Verify and copy to Firebase** reopens the file independently with the password and recovery key and compares it with a fresh server snapshot. A mismatch stops the process. A successful check allows creation of the `diaryMigration/state` marker, which disables original writes. A second source check follows. The tool copies encrypted entries to a fresh archive, checks every stored entry and transactionally publishes a header only if none exists. It reads the result back with both credentials and compares every record with the originals.
4. If interrupted, retain the originals, marker and backup. Retry with the same files. A published copy is verified without rewriting it. An incomplete staging archive is never selected as a live diary. If the source changed, stop and repeat the read-only backup and verification process. Do not remove the marker or enable competing writers.
5. Only after the owner confirms **Migration verified**, use the encrypted build and `firebase.cutover.json` for the final rules and Hosting release. Verify owner sign-in, lock and unlock, and an encrypted backup in the new app. Keep the original collection intact and deny client access. Any removal requires a separate explicit decision. The default release workflow targets the encrypted build.

## Isolated Firebase integration

Use synthetic data only. Keep private records, passwords and backup files out of the emulator, tests, terminal and logs. The owner should handle all secrets and production verification privately on their own device.

- With a Firebase CLI and Java 21 available on PATH, run `npm run test:firestore` before starting the interactive emulator. The suite uses only the disposable `demo-diary-tests` project and clears that project's emulator data between tests.
- For the interactive preview, run `npm run emulator` and `npm run start:emulator` in separate terminals. Visit http://127.0.0.1:3101. This uses a mock owner token and the in-memory `demo-diary` Firestore on 127.0.0.1:8185. All tabs share this test vault. Stopping the emulator discards its data.
- `npm run build:encrypted` writes the authenticated app to `build-encrypted/`, the directory published by Firebase Hosting. It requires verified owner sign-in. Production setup is blocked without a pre-existing encrypted vault. Do not publish this build or the emulator rules before the migration is rehearsed and verified.

The store uses `vaults/{uid}` for the key wrappers, archive ID and authentication proof. Encrypted days live at `vaults/{uid}/archives/{archive}/days/{day}`. A first restore stages a new random archive and reads back every encrypted record before publishing its header. A failed import can leave unpublished ciphertext in a staging archive. A transaction checks the prior revision and updates edited days and the proof together. The UI paginates after reading the full encrypted collection, so opening large diaries will incur reads for all entries.

`firestore.encrypted.rules` defines the post-migration ruleset. It requires a verified owner Google account and matching UID, and denies legacy collection access and deletes. It blocks access from the legacy app. The emulator tests check the candidate rules, without inspecting the rules deployed to production.

## Practice recovery in the local IndexedDB preview

1. Choose a test passphrase of at least 15 characters. Download the recovery file, keep it separate from backups and confirm its contents. Setup writes nothing until confirmation.
2. Write several test entries. Wait for **Saved**, lock, then unlock. Try **Privacy & backups** → **Verify recovery key**.
3. Download an encrypted backup. Use **Verify backup** to reopen the file with the password and separately with the recovery key. The app checks that it matches the current diary.
4. Open the preview in a fresh browser profile and choose **Restore from backup**. Restore checks every entry before writing and cannot overwrite an existing diary. Repeat in another empty profile using the other credential. Compare the content and dates, then reload and unlock.
5. On the lock screen, try **More options → Use recovery key**. Existing backup files keep their original password. Make another backup after changing it.

If a save fails, keep the tab open. Retry or download the encrypted unsaved copy and recover it in an empty profile. Emergency copies are held in memory until the tab closes. Concurrent edits from another tab are rejected, with no automatic merge.

## Format and limitations

V1 uses a random 256-bit diary key. Two independent AES-GCM wrappers protect it. The password wrapper uses Argon2id with a random 16-byte salt, 64 MiB, three iterations and one lane. The recovery file contains a separate random 256-bit secret. The app uses fresh random 96-bit IVs, binds each entry to the diary and day, and authenticates the ordered index and both wrappers. The backup contains the encrypted snapshot only. Dates, entry count and approximate lengths remain visible.

A password change rewraps the same key. Anyone with an old backup and its password could still recover that key. Key replacement and revocation are outside this preview. A valid older snapshot cannot be distinguished from the latest one without an independent reference. The lock unmounts the editor after 15 minutes of inactivity. It cannot protect a compromised browser or guarantee erasure from system memory.

## Before any live migration

- Check owner-only Firestore rules and rehearse with an isolated Firebase emulator. Disable legacy writes for the final snapshot and account for pending edits and older clients.
- Read the complete collection without pagination or a field filter. Stop for duplicate days, invalid IDs, unknown fields or an empty result. Preserve every blank record and exact string.
- Keep independent encrypted copies. Restore the downloaded files into fresh storage with both credentials and compare every document ID and value to the original source. Recheck for source changes.
- Write ciphertext to a separate destination. Re-read and compare all records before switching the app over. Keep the source intact until a separate cleanup decision after verification. Never use an in-place conversion as the first copy.
- The rehearsal helpers accept supplied document snapshots only. They have no connection to Firestore and cannot delete records. Their automated tests use synthetic data.

Run `npm test -- --watchAll=false --watchman=false --runInBand` for crypto, component, local storage and rehearsal tests.
