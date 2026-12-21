# My personal diary

A single-owner React diary with Google sign-in, browser-side encryption and Firestore sync. The encrypted editor is live. Google sign-in grants access to the stored vault. The master password or recovery key unlocks the entries.

- **Using the diary** · [Backups, recovery and troubleshooting](PRIVATE-DIARY.md#backup-choices)
- **Changing the app** · [Architecture, decisions and source files](PRIVATE-DIARY.md#how-the-diary-works)
- **Working with an AI agent** · [Repository instructions](AGENTS.md)

## Development and tests

Use synthetic entries, disposable credentials and a separate browser profile. **`npm start` connects to the configured Firebase project.** For a local preview with no Firebase connection, use the following commands from a fresh checkout.

```sh
npm ci
npm run start:private
```

Open [the local preview](http://127.0.0.1:3100/). It stores an encrypted test vault in that browser profile’s IndexedDB. Clearing site data can erase it. Try the [recovery rehearsal](PRIVATE-DIARY.md#practice-recovery-in-the-local-indexeddb-preview).

| Goal | Command | What it covers |
| --- | --- | --- |
| Run the local suite | `npm test -- --watchAll=false --watchman=false --runInBand` | Crypto, UI, storage, backup workflows and simulated Drive and Apps Script. Emulator suites skip without their local hosts. |
| Test active Firestore rules | `npm run test:firestore` | Disposable `demo-diary-tests` on port 8185. Run before starting the interactive emulator. |
| Try Firestore locally | `npm run emulator` and `npm run start:emulator` in separate terminals | [Local UI](http://127.0.0.1:3101/) with a mock owner and in-memory `demo-diary` on port 8185. All tabs share that test vault. No Drive connection. |
| Test the historical migration | `npm run test:migration` | Synthetic data in `demo-diary-migration` on port 8187. |
| Build without publishing | `npm run build` | Encrypted app in `build-encrypted/`. |

The emulators require the Firebase CLI and Java 21 on PATH. Check [package.json](package.json) for exact commands and [src/index.js](src/index.js) for entry point selection.

## Production releases

- **Hosting** · With an authenticated Firebase CLI, `npm run deploy` builds the encrypted app and publishes Hosting only to `diary-4c95d` using [firebase.json](firebase.json).
- **Firestore** · Review [firestore.encrypted.rules](firestore.encrypted.rules) and test them separately. [firebase.encrypted.json](firebase.encrypted.json) selects these rules for emulator tests. A local test does not establish which rules are live.
- **Monthly backups** · The owner's installed Apps Script is a separate copy. Follow [updating an installed script](PRIVATE-DIARY.md#updating-an-installed-script) when changing the template.

The [historical migration](docs/legacy-migration.md) used separate owner tools and temporary rules. Both `start:backup` and `start:migration` access real Firestore from localhost. Keep these tools out of routine releases.
