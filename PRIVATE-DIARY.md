# Encrypted diary handbook

The encrypted editor is live. The owner completed migration from plaintext and installed the monthly script. For a routine update, use the existing vault and script. The owner can confirm the current schedule privately with **Privacy & backups → Check status**. See [local development and releases](README.md#development-and-tests) and [instructions for agents](AGENTS.md).

- [How the diary works](#how-the-diary-works) · [Format and limitations](#format-and-limitations)
- [Backup choices](#backup-choices) · [Why Google can ask twice](#why-google-can-ask-twice)
- [Manual Google Drive backup](#manual-google-drive-backup) · [Monthly Google Drive backups](#monthly-google-drive-backups)
- [Verify a backup](#verify-a-backup) · [Troubleshooting](#troubleshooting) · [Changing the implementation](#changing-the-implementation)

## How the diary works

1. **Sign in.** [Front.js](src/Front.js) checks the verified Google owner before mounting the encrypted editor. [Firestore rules](firestore.encrypted.rules) enforce the verified owner email, Google sign-in provider and matching UID for client access. A missing production vault blocks setup. The development-only legacy editor is not a recovery option.
2. **Read and unlock.** The lock screen checks whether the server header exists. Idle timeouts clear the form without querying storage again. When you submit a password or recovery key, [firestoreStore.js](src/vault/firestoreStore.js) reads the current header, all days in the selected archive and the header again to detect a changed revision. [Vault.js](src/vault/Vault.js) unlocks the key and checks every entry locally. [Journal.js](src/vault/Journal.js) paginates the display after this full read. Each production unlock attempt needs connectivity and costs a full vault read.
3. **Edit and save.** Days are [local calendar day numbers](src/utils/current-day.js). The editor queues edits per day and waits 750 ms after the last keystroke before saving to Firestore. A transaction checks the prior revision and affected days, then writes encrypted edits and a fresh proof together. A later keystroke stays pending until its own write succeeds. Preserve blank days, whitespace, line endings and Unicode. Conflicting saves require review. There is no automatic merge.
4. **Lock.** Keep **Unlock diary** immediately after the password field. Recovery and sign-out live under **More options**. **Lock** hides the editor immediately and leaves the Google session signed in. With a pending Firestore edit it gives the save up to one second to finish before preparing an encrypted emergency copy. The [idle timer](src/vault/useIdleLock.js) checks for 15 minutes of inactivity, including when returning to the tab. An idle lock prepares any needed copy without waiting for Firestore. See [unsaved edits](#troubleshooting) before closing a tab.

### Firestore layout

| Location | Purpose |
| --- | --- |
| `vaults/{uid}` | Header with `version`, vault `id`, active `archive`, `passwordWrappedKey`, `recoveryWrappedKey` and `proof`. |
| `vaults/{uid}/archives/{archive}/days/{day}` | One document per day with `day`, `iv` and encrypted `data`. The document ID must match the day. |
| `vaults/{uid}/backupStatus/monthly` | Scheduler job ID, state, time zone and last success when available. The owner client can read it. Only the scheduler writes it in normal operation. |
| `days` at the root and `diaryMigration/state` | Legacy source and freeze marker paths. Final client rules deny access. The live app has no dependency on either. |

**Why archives exist.** The initial copy may require many batches. Staging under a fresh archive ID lets the importer read back every encrypted day before publishing the header in a transaction. A failed staging attempt leaves the live pointer untouched. The editor follows the published pointer. Ordinary edits reuse that archive. Archive IDs do not provide backup history.

The rules deny client deletes and restrict updates to the active archive with a changed proof. They validate document shape. The browser verifies the encrypted content. The normal production editor cannot initialize or restore over a vault. Empty-store setup and restore are available in the [IndexedDB preview](src/vault/store.js) and designated emulator projects.

## Format and limitations

[crypto.js](src/vault/crypto.js) defines V1. A `.enc` file is a full JSON snapshot with `version`, `id`, `password`, `recovery`, `entries` and `proof`. Firestore maps the two wrappers to longer field names. The file omits the Firestore archive pointer and scheduler state.

- The browser generates a random 256-bit diary key. The master password derives a wrapping key using Argon2id with a random 16-byte salt, 64 MiB, three iterations and one lane. A separate random 256-bit recovery secret offers a second way to unwrap the same diary key.
- The two encrypted copies of the key travel with the ciphertext so either credential can open a standalone backup. The password and recovery secret stay separate. The owner downloads and confirms the recovery file at setup. There is no later key download or replacement feature.
- AES-GCM uses fresh 96-bit IVs. Each entry authenticates its vault ID and day. The proof authenticates both wrappers and the ordered list of day and IV pairs. Keep descending day order and the V1 validation checks. A complete older valid snapshot can still be replayed without an independent reference.
- Someone reading stored data can see metadata such as day numbers, entry count and approximate lengths. A weak password is vulnerable to guessing against a copy. Use a unique, strong passphrase. The unlocked browser and the delivered app code have access to plaintext. Locking cannot guarantee memory erasure or protect a compromised device.

**Recovery.** Use **Privacy & backups → Verify recovery key** to test the saved secret. With a forgotten password, use **More options → Use recovery key** and set a new one. Losing both credentials leaves no supported way to recover the diary from storage. A Google sign-in alone cannot decrypt it.

**Password changes.** Changing or resetting a password rewraps the same diary key. Once the save succeeds, downloads, verification and **Back up now** immediately use the new revision. Make a fresh independent backup afterward. Older files retain their original wrappers. Access to an older file and its password can still expose that same diary key. Recovery key replacement and automated revocation across historical copies were deliberately deferred. Treat a suspected key compromise as a separate incident.

## Backup choices

Wait for **Saved** before opening **Privacy & backups**. Each regular backup contains the entire encrypted diary as of one revision. The month in a filename indicates when the copy was taken.

| Action | Destination | Source and timing |
| --- | --- | --- |
| **Download encrypted backup** | Browser download, `diary-<UTC timestamp>.enc` | Current in-memory encrypted snapshot. Keep an independent offline copy. |
| **Back up now** | Top level of **My Drive**, `diary-<UTC timestamp>.enc` | Fresh server read checked against the open diary. Creates a separate file every time. |
| **Monthly backups** | **My Drive → Private Diary → YYYY-MM.enc** | First successful scheduled copy for that month. Runs with the diary closed. |

The monthly schedule limits Drive clutter. Up to a month of edits may be missing from the latest scheduled copy, and a failed run can extend that gap. Use **Back up now** after important edits. Manual backups neither delay the schedule nor enter its cleanup policy. Keep the recovery secret separate from all backup locations.

## Why Google can ask twice

The same Google account authorizes **two applications**. Google can [reuse consent within a Cloud project](https://developers.google.com/identity/protocols/oauth2/cross-client-identity). Here the web app uses the Firebase project and the private script uses its own [Apps Script default Cloud project](https://developers.google.com/apps-script/guides/cloud-platform-projects). Pointing the script at the diary's Firestore database does not merge their permissions.

| Question | Diary web app | Owner's monthly script |
| --- | --- | --- |
| How does it authenticate? | Firebase Google sign-in, plus an on-demand popup on each manual backup | Owner authorizes the private script. Its [time-driven trigger](https://developers.google.com/apps-script/guides/triggers/installable) runs under the installing account. |
| Which files does it manage? | New timestamped files it uploads | Its own folder and validated monthly files marked with its job ID |
| How does it access Firestore? | Firebase client subject to owner-only rules | [Firestore REST API](https://firebase.google.com/docs/firestore/use-rest-api#authentication_and_authorization) with Google OAuth and the owner's IAM permissions |

**What Google enforces.** Both use [`drive.file` per-file access](https://developers.google.com/workspace/drive/api/guides/api-specific-auth). Each app can create items and work with files it created or that the user specifically opened with or granted to that app. Google places a [new item without a parent](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) at the top of My Drive. Creating a folder there grants no access to unrelated private files beside it. The two apps do not automatically inherit each other's file access.

**What the code enforces.** The monthly script remembers its folder ID, filters by job ID and checks ownership, sharing, name, parent and checksum before managing a file. The Drive permission itself does not restrict the script to one directory. The `datastore` permission is broader still and can cover other databases the owner administers. The script limits its own reads to the configured vault, active archive and monthly status. Its only Firestore write is the status document. Keep the script private and review changes to its code, collaborators and scopes.

## Manual Google Drive backup

1. Choose **Back up now** and use the signed-in owner account. [authorizeDrive](src/Front.js) calls `reauthenticateWithPopup` on every click, checks the same verified owner and obtains a Drive access token for the upload. A popup can appear even after consent. The app does not force a new consent grant on every click.
2. [DriveBackup.js](src/vault/DriveBackup.js) checks the server revision and decrypts every entry in the browser. [drive.js](src/vault/drive.js) uploads only the encrypted snapshot. It verifies size and SHA-256, or compares downloaded bytes when Drive omits the checksum. No existing file is searched, replaced or deleted.
3. Wait for **Backup verified** and use **View in Drive** to find the file. A cancelled or interrupted upload may leave a file without confirmation. Keep the last verified copy. The Firebase project needs the Drive API enabled. Local preview and emulator modes have no Drive connection.

## Monthly Google Drive backups

The owner chose an independent Apps Script trigger so backups can run with the browser closed without adding a paid Firebase scheduler. [Firestore limits](https://firebase.google.com/pricing), [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas) and available Drive space still apply.

### First installation

1. In the live diary, choose **Privacy & backups → Set up monthly backups** on a computer. Use the owner account to create a private standalone Apps Script. Name it **Private Diary Backup**. Keep its Cloud project on **Default**. No web app deployment is needed.
2. Under **Project Settings**, enable the option to show `appsscript.json`. Use the diary's two copy buttons to replace and save that manifest and `Code.gs` in the script editor. [MonthlyBackup.js](src/vault/schedule/MonthlyBackup.js) fills in the time zone and personalizes the script with the project, owner, UID, vault ID and initial minimum entry count. Never commit the personalized copy. The script needs neither the password nor the recovery secret.
3. Select **install** and click **Run**. Review the requested permissions against the [manifest](src/vault/schedule/appsscript.json). The expected scopes are `drive.file` for backup files, `datastore` for Firestore, `script.external_request` for HTTP requests, `script.scriptapp` for triggers and `userinfo.email` to check the owner. Google may [handle identity separately](https://developers.google.com/identity/protocols/oauth2/resources/granular-permissions).
4. If this is your own trusted script and all permissions match, choose **Select all → Continue**. If the authorization step ends execution, run **install** again. Return to **Privacy & backups → Check status** and look for **On** and **Last monthly copy**. Download the first monthly file from Drive and [verify it privately](#verify-a-backup).

### Schedule and retention

- [Code.gs](src/vault/schedule/Code.gs) creates a `monthlyBackup` trigger if absent and makes the current month's copy during installation. Later runs are on the first of each month around 3 am in the setup time zone. Running `install` again reuses an existing valid file for this month. It does not refresh it with later edits.
- The script checks the encrypted schema, vault ID, stable header revision and minimum entry count. It uploads a complete snapshot under a temporary `.pending` name. Only after checking ownership, location, size and checksum does it rename the file to `YYYY-MM.enc` and verify it again. It remembers the latest upload ID in script properties so a retry can check that file directly if Drive's listing omits it. It cannot decrypt the entries. Status reflects the confirmed file's creation time. **Check status** reads the last report, so it cannot prove the trigger still exists or that a file has survived subsequent deletion.
- The script keeps the latest 12 successful monthly copies plus the first successful copy of each year. Only after confirming the current copy does it move eligible older scheduled files to Trash. It rechecks their identity and checksum. Manual and local files stay outside this policy.
- Run **stop** in the original script to remove its monthly triggers and report **Paused**, keeping the files. If another operation is running, wait for it to finish and retry the same command. If pause confirmation fails, check **Triggers** and run **stop** again. Run **install** in that same project to resume. A missed month cannot be recreated from the current state of the diary.

## Verify a backup

1. Download the exact `.enc` file you want to check. In the diary, open **Privacy & backups → Verify backup**, choose the file and use the password from the time it was created. Select **Check backup**. Repeat independently with the recovery key.
2. The browser verifies the proof, decrypts every entry and compares the file's vault ID and proof data with the snapshot open in this tab. This leaves stored data unchanged. A later edit or password change can produce a difference even for a valid older file. A file that opens but differs may also be from another vault. Check its origin before relying on it.
3. File size, a completed script execution and a matching upload checksum alone cannot establish recoverability. Keep a verified independent copy before changing storage or credentials. The owner should perform real checks privately.

### Practice recovery in the local IndexedDB preview

Use [the browser-only preview](README.md#development-and-tests) with synthetic data. Create a disposable passphrase of at least 15 characters. Download and confirm the recovery file. Write several days, wait for **Saved**, lock and unlock. Verify the recovery key, download a backup and test both credentials.

In a fresh, empty preview profile, choose **Restore from backup**. All entries must decrypt before the store accepts a first write. Check content and dates, reload and unlock. Repeat with the other credential in another empty profile. Test **More options → Use recovery key** and verify that the old backup still opens with its original password.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| **Unsaved**, another tab edited the diary, or the network stalled | Keep the tab open. Retry the save or use **Download unsaved copy** when available. You can also choose **Lock** during a stalled Firestore save. A write already sent may still finish. Preserve both versions before reconciling changes. |
| **Save emergency backup** | Download each copy. Check that all the files finished saving, then choose **I saved all copies** to clear the in-memory copies and allow sign-out. Confirmation does not sync the edits. If the lock screen offers **Retry encrypted copy**, keep the tab open and retry. The editor stays hidden during this step. |
| Another tab signed you out with edits pending | Sign back in as the same owner in the original tab. The editor captures pending drafts, including changes still waiting for autosave. [Emergency copies](src/vault/useEmergencyBackups.js) stay encrypted in that tab's memory. Closing or reloading it can lose them. If the browser cannot encrypt even after retrying during forced sign-out, the warning identifies the missing copy. Check the last saved entries. Acknowledging the warning cannot recover those edits. |
| A `.pending` file or conflicting monthly filenames in Drive | Keep all files. A `.pending` file did not finish publication. Check script executions and retry **install** in the existing project. An altered or unverified file already using this month's final name blocks a duplicate. Preserve it under a separate name and verify the new monthly file privately. |
| **Untitled project** or an [unverified app warning](https://developers.google.com/apps-script/guides/client-verification) | The displayed name alone cannot establish identity. Check that the prompt came from running your own private script, confirm the owner, review the code and compare scopes under **Overview**. Back out if anything is unfamiliar. Switching Cloud projects changes authorization and cannot be reversed to Default. |
| Missed a permission and retries give an account or permissions error | In the original editor, check that `install()` calls [`ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL)`](https://developers.google.com/apps-script/reference/script/script-app#requireAllScopes(AuthMode)) **before** `run_('install')`. Save and run **install** to request missing permissions. Review them and retry after consent. Check the effective account and Firestore IAM access if it persists. |
| No copy, **Backup needs attention** or **Backup overdue** | Check the original project's triggers, executions, [failure notices](https://developers.google.com/apps-script/guides/triggers/installable#errors_in_triggers), Drive space and folder sharing. The app flags active schedules with no last success or a copy over 32 days old. Preserve existing files, fix the cause, retry **install**, then check status and verify the file. |
| Live vault missing or backup verification fails | Keep the files and credentials separate and intact. Check account, connectivity and which password applied. Production has no self-service overwrite or restore. An actual disaster recovery needs a separately reviewed plan with the owner. |

## Changing the implementation

- **Storage and crypto** · Coordinate [crypto.js](src/vault/crypto.js), [the Firestore adapter](src/vault/firestoreStore.js), rules, the backup reader and the scheduler's independent format checks. Rehearse old-file compatibility with both credentials, interrupted writes and concurrent tabs. Retain the original data through verification.
- **Drive** · A dedicated manual folder and fewer popups have been discussed as possible improvements. The current manual client has no automatic access to the scheduler's folder. Preserve per-file access and separate retention if revisiting either idea.
- **Tests** · [Manual upload tests](src/vault/drive.test.js) cover transport verification. [Scheduler tests](src/vault/schedule/schedule.test.js) run the actual template with simulated services. [Vault tests](src/vault/Vault.test.js) cover user flows and emergency copies. See the [test commands](README.md#development-and-tests). Synthetic tests cannot confirm a particular installation.
- **Release** · Treat [Hosting, rules and Apps Script](README.md#production-releases) separately. Document any new permissions, file layout or retention policy here as part of the change.

### Updating an installed script

The repo contains a template. Publishing Hosting changes what future installations copy. It cannot patch an existing private script. Tell the owner which lines to change in the original Apps Script project. Preserve the personalized `const diary` configuration, setup time zone, script properties and folder binding. The raw `__DIARY_CONFIG__` placeholder will not work in the editor. Avoid starting a second project with a new job ID.

For the monthly upload and pause fixes, replace the section from `function matches_(` through the end of the original script with the corresponding section of [Code.gs](src/vault/schedule/Code.gs). Keep the earlier code, including the permission check in `install`. These changes need no new scopes or manifest changes.

After saving the reviewed update, run **install** in that project, check for one monthly trigger and confirm the last copy. If this month's file already exists, a successful retry only checks that file. Use the synthetic tests to exercise the new upload path and verify the next new monthly file privately.

### Migration history

The original conversion used a verified two-credential backup, a freeze marker, a staged encrypted copy and a separate rules and Hosting cutover. See the [historical procedure](docs/legacy-migration.md) for the original checks. Those tools target the old plaintext schema and cannot restore the current encrypted diary under final rules.
