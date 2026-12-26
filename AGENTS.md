# Working on the diary

This is a live, single-owner encrypted diary. Read [the handbook](PRIVATE-DIARY.md) for the relevant design decisions and [the README](README.md#development-and-tests) for commands. Keep the handbook current when behavior changes.

## Protect the owner's data

- The owner has explicitly asked agents to leave real journal records private. Work from source and synthetic fixtures. Do not open real entries, backups, an unlocked session or production data to investigate a bug.
- Keep passwords, recovery keys, tokens, generated owner-specific scripts, screenshots and private data out of the repo, logs and chat. The owner performs live unlocks, OAuth consent and private file checks. Ask for a status or sanitized error if needed.
- Use `npm run start:private` or the isolated emulator. Plain `npm start` targets the configured Firebase project. The historical backup and migration servers also access production.
- Preserve every record, including blank days. Before any data conversion, rehearse restore with synthetic data and have the owner verify independent backups with both credentials. Keep existing copies until the owner explicitly approves any cleanup.

## Change the right component

- [Editor and storage](PRIVATE-DIARY.md#how-the-diary-works) · Follow `src/Front.js` into `src/vault/`. Keep production closed on missing data or failed checks. Preserve stale-write detection and the emergency download path.
- [Encryption and recovery](PRIVATE-DIARY.md#format-and-limitations) · Keep plaintext and unwrapped keys on the owner's device. Preserve existing files and both unlock methods when changing formats.
- [Drive and permissions](PRIVATE-DIARY.md#why-google-can-ask-twice) · Manual and scheduled backups use separate Google projects. Keep per-file Drive access and manual copies outside scheduled cleanup. Hosting cannot update an installed script.
- [Release boundaries](README.md#production-releases) · Hosting, Firestore rules and private script updates are separate actions. The legacy migration has already happened. Do not restore temporary rules or enable plaintext fallback during troubleshooting.

Run the relevant [synthetic tests](README.md#development-and-tests). Report what was tested locally, what was deployed, and anything that still needs private verification.
