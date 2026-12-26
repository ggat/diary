import {
    collection, doc, getDocFromServer, getDocsFromServer, runTransaction, writeBatch,
} from "firebase/firestore";

export function header(snapshot, archive) {
    const { version, id, password, recovery, proof } = snapshot;
    return { version, id, archive, passwordWrappedKey: password, recoveryWrappedKey: recovery, proof };
}

function sameEntry(a, b) {
    return a?.day === b?.day && a?.iv === b?.iv && a?.data === b?.data;
}

function assertCurrent(current, previous) {
    if (!current || current.id !== previous.id || current.proof.data !== previous.proof.data ||
        current.proof.iv !== previous.proof.iv) {
        throw new Error("Diary revision changed");
    }
}

async function readEntries(ref) {
    const result = await getDocsFromServer(ref);
    return result.docs.map((item) => {
        const entry = item.data();
        if (String(entry.day) !== item.id) throw new Error("Inconsistent entry ID");
        return entry;
    }).sort((a, b) => b.day - a.day);
}

// A backup can span many batches. Until the header is published, a failed
// import cannot appear as a partially restored diary. Every retry uses a new ID.
export async function stage(db, ref, entries) {
    let batch = writeBatch(db);
    let count = 0;
    let bytes = 0;
    for (const entry of entries) {
        // Leave room for all three rule lookups per operation even if uncached.
        if (count >= 6 || bytes + entry.data.length > 6000000) {
            await batch.commit();
            batch = writeBatch(db);
            count = bytes = 0;
        }
        batch.set(doc(ref, String(entry.day)), entry);
        bytes += entry.data.length;
        count++;
    }
    if (count) await batch.commit();
    const saved = await readEntries(ref);
    if (saved.length !== entries.length || saved.some((e, i) => !sameEntry(e, entries[i]))) {
        throw new Error("Incomplete encrypted copy");
    }
}

export function firestoreStore(db, uid) {
    const root = doc(db, "vaults", uid);
    const archives = collection(root, "archives");
    const days = (archive) => collection(archives, archive, "days");
    // Never initialize an empty production diary over an unmigrated account.
    const canCreate = db.app.options.projectId === "demo-diary" || db.app.options.projectId === "demo-diary-tests";
    return {
        remote: true,
        canCreate,
        schedule: canCreate ? null : {
            project: db.app.options.projectId,
            uid,
            async readStatus() {
                return (await getDocFromServer(doc(root, "backupStatus", "monthly"))).data();
            },
        },
        async exists() {
            return (await getDocFromServer(root)).exists();
        },
        async read() {
            const data = (await getDocFromServer(root)).data();
            if (!data) return undefined;
            const { version, id, archive, passwordWrappedKey, recoveryWrappedKey, proof } = data;
            const entries = await readEntries(days(archive));
            assertCurrent((await getDocFromServer(root)).data(), data);
            return { version, id, password: passwordWrappedKey, recovery: recoveryWrappedKey, proof, entries };
        },
        async commit(previous, next) {
            if (!previous) {
                if (!canCreate || (await getDocFromServer(root)).exists()) {
                    throw new Error("Setup unavailable");
                }
                const archive = doc(archives).id;
                await stage(db, days(archive), next.entries);
                await runTransaction(db, async (tx) => {
                    if ((await tx.get(root)).exists()) throw new Error("Already initialized");
                    tx.set(root, header(next, archive));
                });
                return;
            }

            const before = new Map(previous.entries.map((e) => [e.day, e]));
            const after = new Map(next.entries.map((e) => [e.day, e]));
            if (next.id !== previous.id || after.size !== next.entries.length ||
                previous.entries.some((e) => !after.has(e.day))) {
                throw new Error("Destructive change blocked");
            }
            const edits = next.entries.filter((e) => !sameEntry(before.get(e.day), e));
            await runTransaction(db, async (tx) => {
                const current = (await tx.get(root)).data();
                assertCurrent(current, previous);
                const ref = days(current.archive);
                for (const entry of edits) {
                    const actual = (await tx.get(doc(ref, String(entry.day)))).data();
                    if (!sameEntry(actual, before.get(entry.day))) throw new Error("Conflicting edit");
                }
                for (const entry of edits) tx.set(doc(ref, String(entry.day)), entry);
                tx.set(root, header(next, current.archive));
            });
        },
    };
}
