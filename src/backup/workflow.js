/* global globalThis */
import { deleteDB } from "idb";
import { unlock, openBackup } from "../vault/crypto";
import { prepareArchive, verifyArchive } from "../vault/rehearsal";
import { localStore } from "../vault/store";

export class BackupError extends Error {}

// Never propagate SDK errors, document identifiers or file contents to the page.
async function readSource(source) {
    try {
        return await source.read();
    } catch {
        throw new BackupError("Couldn’t read the complete diary. Check your connection and account access.");
    }
}

export async function createCopy(source, empty, recoverySecret) {
    const credential = { type: "recovery", value: recoverySecret };
    let key;
    try {
        key = await unlock(empty, credential);
    } catch {
        throw new BackupError("Select the recovery file you just saved for this backup.");
    }
    const docs = await readSource(source);
    try {
        const text = await prepareArchive(docs, empty, key);
        await verifyArchive(docs, text, credential);
        return text;
    } catch {
        throw new BackupError("Couldn’t preserve every record. The diary may be empty or contain an unexpected record format. No backup was issued.");
    }
}

// Each restore gets a fresh, disposable database. Never open the user's local
// diary database, and never write decrypted content to IndexedDB.
async function restoreCopy(text, credential) {
    let snapshot;
    try {
        ({ snapshot } = await openBackup(text, credential));
    } catch {
        throw new BackupError(credential.type === "password"
            ? "Couldn’t open the backup. Check your master password and the encrypted file."
            : "Couldn’t recover this backup. Check the recovery file.");
    }
    const name = "diary-restore-test-" + globalThis.crypto.randomUUID();
    const temp = localStore(name);
    try {
        await temp.commit(undefined, snapshot);
        const copy = JSON.stringify(await temp.read());
        if (copy !== JSON.stringify(snapshot)) throw new Error("Storage mismatch");
        return copy;
    } finally {
        await temp.close();
        await deleteDB(name);
    }
}

export async function verifyCopies(source, text, password, secret, expected) {
    if (expected && expected !== text) {
        throw new BackupError("Select the exact encrypted backup you just downloaded.");
    }
    const master = { type: "password", value: password };
    const recovery = { type: "recovery", value: secret };
    const first = await restoreCopy(text, master);
    const second = await restoreCopy(text, recovery);
    // One fresh unfiltered server read after both restores catches edits since
    // download, including added, removed and blank entries.
    const docs = await readSource(source);
    try {
        const count = await verifyArchive(docs, first, master);
        await verifyArchive(docs, second, recovery);
        return count;
    } catch {
        throw new BackupError("The restored diary doesn’t match the current source. Keep your files and originals. Check for edits before making a fresh backup.");
    }
}
