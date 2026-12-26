/** @jest-environment node */
/* global globalThis */
import { webcrypto } from "crypto";
import { atob, btoa } from "buffer";
import { readFileSync } from "fs";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDocFromServer, setDoc, deleteDoc, getDocsFromServer, collection } from "firebase/firestore";
import { changePassword, createVault, openBackup, saveDay, unlock } from "./crypto";
import { prepareArchive, verifyArchive } from "./rehearsal";
import { firestoreStore } from "./firestoreStore";

Object.assign(globalThis, { crypto: webcrypto, atob, btoa });

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const suite = ["127.0.0.1:8185", "127.0.0.1:8186"].includes(emulator)
    ? describe : describe.skip;
suite("isolated Firestore vault", () => {
    const claims = {
        email: "g.gatenashvili@gmail.com", email_verified: true,
        firebase: { sign_in_provider: "google.com", identities: {} },
    };
    const uid = "synthetic-owner";
    const password = { type: "password", value: "synthetic test only 123" };
    let env, db, store, empty, key, recovery;
    jest.setTimeout(60000);

    beforeAll(async () => {
        env = await initializeTestEnvironment({
            projectId: "demo-diary-tests",
            firestore: { host: "127.0.0.1", port: Number(emulator.split(":")[1]),
                rules: readFileSync("firestore.encrypted.rules", "utf8") },
        });
        db = env.authenticatedContext(uid, claims).firestore();
        store = firestoreStore(db, uid);
        const created = await createVault(password.value);
        empty = created.snapshot;
        recovery = { type: "recovery", value: created.secret };
        key = await unlock(empty, password);
    });
    afterAll(async () => env?.cleanup());
    beforeEach(async () => env.clearFirestore());

    test("only the verified owner can get the scheduler status and no client can change it", async () => {
        const path = "vaults/" + uid + "/backupStatus/monthly";
        await env.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), path), { state: "active" });
        });
        expect((await getDocFromServer(doc(db, path))).data()).toEqual({ state: "active" });
        for (const ctx of [
            env.unauthenticatedContext(),
            env.authenticatedContext("someone-else", claims),
            env.authenticatedContext(uid, { ...claims, email_verified: false }),
        ]) await assertFails(getDocFromServer(doc(ctx.firestore(), path)));
        await assertFails(setDoc(doc(db, path), { state: "active" }));
        await assertFails(deleteDoc(doc(db, path)));
        await assertFails(getDocsFromServer(collection(db, "vaults/" + uid + "/backupStatus")));
        await assertFails(getDocFromServer(doc(db, "vaults/" + uid + "/backupStatus/other")));
    });

    test("only the verified Google owner gets access, no deletes or plaintext writes", async () => {
        await store.commit(undefined, empty);
        const header = doc(db, "vaults", uid);
        const path = (await getDocFromServer(header)).data().archive;
        const entry = doc(header, "archives", path, "days", "1");
        for (const context of [
            env.unauthenticatedContext(),
            env.authenticatedContext("other", claims),
            env.authenticatedContext(uid, { ...claims, email: "other@example.com" }),
            env.authenticatedContext(uid, { ...claims, email_verified: false }),
            env.authenticatedContext(uid, { ...claims, firebase: { sign_in_provider: "password" } }),
        ]) {
            const other = context.firestore();
            for (const ref of [header, entry]) {
                await assertFails(getDocFromServer(doc(other, ref.path)));
                await assertFails(setDoc(doc(other, ref.path), { content: "test" }));
            }
        }
        await assertFails(deleteDoc(header));
        await assertFails(setDoc(entry, { day: 1, content: "test" }));
        await assertFails(setDoc(entry, { day: 1, iv: "x".repeat(16), data: "x".repeat(24) }));
        await assertFails(setDoc(doc(db, "days", "test"), { content: "synthetic only" }));
        await assertFails(getDocsFromServer(collection(db, "days")));
        await assertFails(getDocsFromServer(collection(db, "vaults")));
    });

    test("new entries, edits, password changes and conflict protection across sessions", async () => {
        expect(await store.exists()).toBe(false);
        expect(await store.read()).toBeUndefined();
        await store.commit(undefined, empty);
        expect(await store.exists()).toBe(true);
        const next = await saveDay(empty, key, 11, "synthetic entry");
        await store.commit(empty, next);
        const other = firestoreStore(env.authenticatedContext(uid, claims).firestore(), uid);
        const fromServer = await other.read();
        expect(fromServer).toEqual(next);
        expect(JSON.stringify(fromServer)).not.toContain("synthetic entry");
        const updated = await saveDay(fromServer, key, 11, "synthetic updated");
        await other.commit(fromServer, updated);
        await expect(store.commit(next, await saveDay(next, key, 11, "stale"))).rejects.toThrow();
        await expect(store.commit(updated, empty)).rejects.toThrow();
        await expect(store.commit(undefined, empty)).rejects.toThrow();
        const reset = await changePassword(updated, recovery, "synthetic new password");
        await store.commit(updated, reset);
        expect(await other.read()).toEqual(reset);
        const restored = await openBackup(JSON.stringify(await other.read()), recovery);
        expect(restored.records).toEqual([{ day: 11, content: "synthetic updated" }]);
    });

    test("multibatch restore verifies 1,000 generated records using both credentials", async () => {
        const source = Array.from({ length: 1000 }, (_, i) => ({
            id: String(i), data: () => ({ day: i, content: i % 10 ? "synthetic " + i + " 🔒" : "" }),
        }));
        const archive = await prepareArchive(source, empty, key);
        const restored = await openBackup(archive, recovery);
        await store.commit(undefined, restored.snapshot);
        const persisted = JSON.stringify(await store.read());
        for (const credential of [password, recovery]) {
            expect(await verifyArchive(source, persisted, credential)).toBe(source.length);
        }
    });

    test("failed staging never publishes an incomplete diary", async () => {
        const invalid = await saveDay(empty, key, 123, "test");
        invalid.entries[0].content = "reject extra field";
        await expect(store.commit(undefined, invalid)).rejects.toThrow();
        expect(await store.read()).toBeUndefined();
        await store.commit(undefined, empty);
        expect(await store.read()).toEqual(empty);
    });
});
