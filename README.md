# My personal diary

## Encrypted diary

The standard build targets the encrypted vault. Sign in with Google and unlock with your master password. In **Privacy & backups**, choose **Set up monthly backups** once for [automatic Google Drive backups](PRIVATE-DIARY.md#monthly-google-drive-backups). Use **Back up now** for an extra [manual copy](PRIVATE-DIARY.md#manual-google-drive-backup) or **Download encrypted backup** for a local copy. Keep the recovery key separate.

## Before migration

Run `npm run start:backup` to open the [owner-only backup workflow](PRIVATE-DIARY.md#owner-only-backup-before-migration) at http://localhost:3102/. This only works while the original collection is readable. Final access rules block this legacy workflow.

## Encrypted diary preview

Run `npm run start:private` for a browser-only test diary. Use `npm run emulator` and `npm run start:emulator` for the isolated Firestore version. See [recovery and migration checks](PRIVATE-DIARY.md).

## Get Started


### Install Dependencies
`npm install`

### Start the app

`npm start`


### Update Hosting after the production switch

Prerequisite: Deployment requires `firebase` command to be in PATH, it is part of the firebase-tools npm package.

`npm install -g firebase-tools`

The deployment command rebuilds the encrypted application and updates Hosting only. Firestore rules are handled separately.

`npm run deploy`
