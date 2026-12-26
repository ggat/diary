# Historical migration from plaintext

**The encrypted diary is already live.** This is a record of the one-time conversion from the original top-level `days` collection. For current backups and recovery, use the [diary handbook](../PRIVATE-DIARY.md#backup-choices).

The tools below run on localhost and connect to **production Firestore**. The final [encrypted rules](../firestore.encrypted.rules) deny legacy access. Keep them in place. A missing vault or an older backup is not a reason to repeat this procedure. For development, use [isolated tests](../README.md#development-and-tests).

## Before any live migration

- Check owner-only Firestore rules and rehearse with an isolated Firebase emulator. Disable legacy writes for the final snapshot and account for pending edits and older clients.
- Read the complete collection without pagination or a field filter. Stop for duplicate days, invalid IDs, unknown fields or an empty result. Preserve every blank record and exact string.
- Keep independent encrypted copies. Restore the downloaded files into fresh storage with both credentials and compare every document ID and value to the original source. Recheck for source changes.
- Write ciphertext to a separate destination. Re-read and compare all records before switching the app over. Keep the source intact until a separate cleanup decision after verification. Never use an in-place conversion as the first copy.
- The rehearsal helpers accept supplied document snapshots only. They have no connection to Firestore and cannot delete records. Their automated tests use synthetic data.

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
