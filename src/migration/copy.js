import {
    collection, doc, getDocFromServer, getDocsFromServer, runTransaction,
} from "firebase/firestore";
import { BackupError, verifyCopies } from "../backup/workflow";
import { verifyArchive } from "../vault/rehearsal";
import { firestoreStore, header, stage } from "../vault/firestoreStore";

async function freeze(db, uid) {
    const marker = doc(db, "diaryMigration", "state");
    await runTransaction(db, async (tx) => {
        const current = await tx.get(marker);
        if (!current.exists()) {
            tx.set(marker, { uid, frozen: true });
        } else if (current.data().uid !== uid || current.data().frozen !== true) {
            throw new Error("Unexpected migration state");
        }
    });
}

// No write to /days. An existing destination is only verified, never changed.
// Only this owner-run tool can initialize production. Normal setup stays disabled.
export async function migrate(db, uid, text, password, secret, progress) {
    const source = { read: async () => (await getDocsFromServer(collection(db, "days"))).docs };
    const credentials = [
        { type: "password", value: password },
        { type: "recovery", value: secret },
    ];
    progress("Checking both restore methods against the live diary…");
    await verifyCopies(source, text, password, secret);
    const snapshot = JSON.parse(text);
    const root = doc(db, "vaults", uid);
    const store = firestoreStore(db, uid);
    const existing = await getDocFromServer(root);
    if (existing.exists() && existing.data().id !== snapshot.id) {
        throw new BackupError("Another encrypted diary already exists. No copy was replaced.");
    }

    progress("Pausing original edits and checking again…");
    await freeze(db, uid);
    const original = await source.read();
    await verifyArchive(original, text, credentials[0]);

    if (!existing.exists()) {
        progress("Copying encrypted entries and checking every saved record…");
        const archive = doc(collection(root, "archives")).id;
        await stage(db, collection(root, "archives", archive, "days"), snapshot.entries);
        await runTransaction(db, async (tx) => {
            if ((await tx.get(root)).exists()) throw new Error("Already published");
            tx.set(root, header(snapshot, archive));
        });
    }
    progress("Reopening the saved diary with both credentials…");
    const destination = await store.read();
    if (destination?.id !== snapshot.id || destination.proof.data !== snapshot.proof.data ||
        destination.proof.iv !== snapshot.proof.iv) {
        throw new Error("Different destination");
    }
    const saved = JSON.stringify(destination);
    const finalSource = await source.read();
    for (const credential of credentials) {
        await verifyArchive(finalSource, saved, credential);
    }
    return finalSource.length;
}
