import { openDB } from "idb";

// Local browser storage. A failed transaction or stale tab cannot replace the
// previous snapshot. Restore uses the same create-only path as initial setup.
export function localStore(name = "diary-encrypted-preview-v1") {
    const db = openDB(name, 1, {
        upgrade(database) {
            database.createObjectStore("vaults");
        },
    });
    return {
        async close() {
            (await db).close();
        },
        async exists() {
            const count = await (await db).count("vaults", "current");
            return count > 0;
        },
        async read() {
            return (await db).get("vaults", "current");
        },
        async commit(previous, next) {
            const tx = (await db).transaction("vaults", "readwrite");
            const current = await tx.store.get("current");
            const canWrite = previous
                ? current?.id === previous.id && next.id === previous.id &&
                    current.proof.data === previous.proof.data
                : current === undefined;
            if (!canWrite) {
                await tx.done;
                throw new Error("Diary changed in another tab");
            }
            await Promise.all([tx.store.put(next, "current"), tx.done]);
        },
    };
}
