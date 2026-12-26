/** @jest-environment node */
/* global globalThis */
import { webcrypto } from "crypto";
import { serialize, deserialize } from "v8";
import { atob, btoa } from "buffer";
import { readFileSync } from "fs";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import {
    collection, doc, getDocFromServer, getDocsFromServer, deleteDoc, setDoc, writeBatch, setLogLevel,
} from "firebase/firestore";
import { createVault, unlock } from "../vault/crypto";
import { prepareArchive, verifyArchive } from "../vault/rehearsal";
import { firestoreStore } from "../vault/firestoreStore";
import { migrate } from "./copy";

Object.assign(globalThis, {
    crypto: webcrypto, atob, btoa, DOMException: class DOMException extends Error {},
    structuredClone: (value) => deserialize(serialize(value)),
});
require("fake-indexeddb/auto");

const suite = process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8187" ? describe : describe.skip;
suite("isolated production migration rehearsal", () => {
    const claims = {
        email: "g.gatenashvili@gmail.com", email_verified: true,
        firebase: { sign_in_provider: "google.com", identities: {} },
    };
    const uid = "synthetic-owner";
    const password = "only for this synthetic test";
    const sample = Array.from({ length: 207 }, (_, day) => ({
        id: String(day), data: () => ({ day, content: day % 7 ? "synthetic 🔒 ქართული " + day + "\r\n " : "" }),
    }));
    let env, db, text, secret, root, marker;
    jest.setTimeout(60000);

    beforeAll(async () => {
        setLogLevel("silent");
        env = await initializeTestEnvironment({
            projectId: "demo-diary-migration",
            firestore: { host: "127.0.0.1", port: 8187,
                rules: readFileSync("firestore.migration.rules", "utf8") },
        });
        db = env.authenticatedContext(uid, claims).firestore();
        root = doc(db, "vaults", uid);
        marker = doc(db, "diaryMigration", "state");
        const setup = await createVault(password);
        secret = setup.secret;
        text = await prepareArchive(sample, setup.snapshot, await unlock(setup.snapshot, { type: "recovery", value: secret }));
    });
    afterAll(async () => env?.cleanup());
    beforeEach(async () => {
        await env.clearFirestore();
        await env.withSecurityRulesDisabled(async (ctx) => {
            const admin = ctx.firestore();
            const batch = writeBatch(admin);
            for (const item of sample) batch.set(doc(admin, "days", item.id), item.data());
            await batch.commit();
        });
    });

    test("a bad password, incorrect key or stale backup never freezes or publishes", async () => {
        await expect(migrate(db, uid, text, "wrong", secret, jest.fn())).rejects.toThrow();
        await expect(migrate(db, uid, text, password, "wrong", jest.fn())).rejects.toThrow();
        await setDoc(doc(db, "days", "0"), { day: 0, content: "edited" });
        await expect(migrate(db, uid, text, password, secret, jest.fn())).rejects.toThrow();
        expect((await getDocFromServer(marker)).exists()).toBe(false);
        expect((await getDocFromServer(root)).exists()).toBe(false);
    });

    test("only the verified owner can freeze and protected originals cannot be deleted", async () => {
        for (const ctx of [
            env.unauthenticatedContext(), env.authenticatedContext("outsider", { ...claims, email: "other@example.com" }),
            env.authenticatedContext(uid, { ...claims, email_verified: false }),
        ]) {
            const other = ctx.firestore();
            await assertFails(getDocsFromServer(collection(other, "days")));
            await assertFails(setDoc(doc(other, marker.path), { uid, frozen: true }));
            await assertFails(getDocFromServer(doc(other, root.path)));
        }
        await assertFails(deleteDoc(doc(db, "days", "0")));
        const batch = writeBatch(db);
        batch.set(marker, { uid, frozen: true });
        batch.set(doc(db, "days", "0"), { day: 0, content: "late edit" });
        await assertFails(batch.commit());
        await assertFails(setDoc(doc(root, "archives", "a".repeat(20), "days", "0"), JSON.parse(text).entries.at(-1)));
    });

    test("a full copy and retry verify both keys without changing any original or overwriting the destination", async () => {
        expect(await migrate(db, uid, text, password, secret, jest.fn())).toBe(sample.length);
        const original = (await getDocsFromServer(collection(db, "days"))).docs;
        expect(await verifyArchive(original, text, { type: "password", value: password })).toBe(sample.length);
        const published = (await getDocFromServer(root)).data();
        const encrypted = await firestoreStore(db, uid).read();
        expect(encrypted).toEqual(JSON.parse(text));
        expect(JSON.stringify(encrypted)).not.toContain("synthetic");
        expect(await migrate(db, uid, text, password, secret, jest.fn())).toBe(sample.length);
        expect((await getDocFromServer(root)).data()).toEqual(published);
        await assertFails(setDoc(doc(db, "days", "0"), { day: 0, content: "late edit" }));
        await assertFails(setDoc(doc(db, "days", "999"), { day: 999, content: "additional" }));
        await assertFails(deleteDoc(marker));
        await assertFails(deleteDoc(root));
        await assertFails(setDoc(root, published));
        await assertFails(setDoc(doc(root, "archives", published.archive, "days", "0"), encrypted.entries.at(-1)));
    });
});
