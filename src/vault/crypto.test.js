/** @jest-environment node */
/* global globalThis */
import { webcrypto } from "crypto";
import { serialize, deserialize } from "v8";
import { atob, btoa } from "buffer";
import {
    changePassword, createVault, openBackup, readDays, saveDay, unlock,
} from "./crypto";
import { localStore } from "./store";
import { prepareArchive, verifyArchive } from "./rehearsal";

// Jest 27's node environment omits several browser globals available in Node 20.
Object.assign(globalThis, {
    crypto: webcrypto, atob, btoa,
    DOMException: class DOMException extends Error {},
    structuredClone: (value) => deserialize(serialize(value)),
});
require("fake-indexeddb/auto");
const password = { type: "password", value: "only a synthetic test password" };
const recovery = { type: "recovery" };
const records = [
    { day: 20500, content: "first line\nქართული 🔒\r\n " },
    { day: 20499, content: "" },
    { day: 20000, content: "a".repeat(70000) },
];
let snapshot, key;

beforeAll(async () => {
    const setup = await createVault(password.value);
    recovery.value = setup.secret;
    key = await unlock(setup.snapshot, password);
    snapshot = setup.snapshot;
    for (const record of records) {
        snapshot = await saveDay(snapshot, key, record.day, record.content);
    }
});

test("encrypted storage contains neither credentials nor plaintext", async () => {
    const text = JSON.stringify(snapshot);
    for (const value of [password.value, recovery.value, "first line", "ქართული", "a".repeat(50)]) {
        expect(text).not.toContain(value);
    }
    expect(key.extractable).toBe(false);
    const again = await saveDay(snapshot, key, records[0].day, records[0].content);
    expect(again.entries[0].iv).not.toBe(snapshot.entries[0].iv);
    expect(await readDays(again, key)).toEqual(records);
});

test.each([password, recovery])("fresh storage restore with $type preserves every record", async (credential) => {
    const target = localStore(credential.type);
    expect(await target.exists()).toBe(false);
    const loaded = await openBackup(JSON.stringify(snapshot), credential);
    expect(loaded.records).toEqual(records);
    await target.commit(undefined, loaded.snapshot);
    expect(await target.exists()).toBe(true);
    const restored = await target.read();
    expect(await readDays(restored, await unlock(restored, credential))).toEqual(records);
});

test("wrong credentials fail closed", async () => {
    await expect(unlock(snapshot, { ...password, value: "wrong" })).rejects.toThrow();
    await expect(unlock(snapshot, { ...recovery, value: "diary-v1-" + btoa("x".repeat(32)) })).rejects.toThrow();
});

test.each([password, recovery])("change password via $type preserves recovery and entries", async (credential) => {
    const nextPassword = { ...password, value: "a different synthetic test password" };
    const next = await changePassword(snapshot, credential, nextPassword.value);
    expect(next.entries).toEqual(snapshot.entries);
    expect(next.recovery).toEqual(snapshot.recovery);
    await expect(unlock(next, password)).rejects.toThrow();
    for (const auth of [nextPassword, recovery]) {
        expect(await readDays(next, await unlock(next, auth))).toEqual(records);
    }
});

test("missing, duplicated, corrupt or swapped data cannot restore", async () => {
    const text = JSON.stringify(snapshot);
    for (const corrupt of [
        (s) => s.entries.pop(),
        (s) => s.entries.push(s.entries[0]),
        (s) => s.entries[0].day++,
        (s) => s.entries[0].data = s.entries[1].data,
        (s) => s.password.iv = s.recovery.iv,
        (s) => s.version++,
        (s) => s.entries[0].content = "plaintext",
    ]) {
        const copy = JSON.parse(text);
        corrupt(copy);
        await expect(openBackup(JSON.stringify(copy), recovery)).rejects.toThrow();
    }
    await expect(openBackup(text.slice(0, -1), recovery)).rejects.toThrow();
});

test("a second setup, restore or stale save never replaces the current snapshot", async () => {
    const store = localStore("conflict");
    await store.commit(undefined, snapshot);
    const next = await saveDay(snapshot, key, 20501, "newer");
    await store.commit(snapshot, next);
    await expect(store.commit(undefined, snapshot)).rejects.toThrow();
    await expect(store.commit(snapshot, snapshot)).rejects.toThrow();
    expect(await store.read()).toEqual(next);
});

describe("read-only migration rehearsal", () => {
    const document = (day, content, extra = {}) => ({
        id: String(day), data: () => ({ day, content, ...extra }),
    });
    const source = Array.from({ length: 1000 }, (_, index) =>
        document(17000 + 2 * index, index % 13 ? " \t" + index + " ქართული 🔒\r\n" : ""));
    let archive, empty, archiveKey, archiveRecovery;

    beforeAll(async () => {
        const created = await createVault(password.value);
        empty = created.snapshot;
        archiveRecovery = { type: "recovery", value: created.secret };
        archiveKey = await unlock(empty, archiveRecovery);
        archive = await prepareArchive(source, empty, archiveKey);
    });

    test("both credentials restore 1,000 exact source records independently", async () => {
        for (const credential of [password, archiveRecovery]) {
            expect(await verifyArchive(source, archive, credential)).toBe(1000);
            const destination = localStore("fresh-copy-" + credential.type);
            const restored = await openBackup(archive, credential);
            await destination.commit(undefined, restored.snapshot);
            const persisted = JSON.stringify(await destination.read());
            expect(await verifyArchive(source, persisted, credential)).toBe(1000);
        }
    });

    test("stale source, unexpected fields, malformed IDs and duplicates block conversion", async () => {
        const changed = [...source];
        changed[0] = document(17000, "modified after backup");
        await expect(verifyArchive(changed, archive, archiveRecovery)).rejects.toThrow();
        await expect(verifyArchive(source.slice(1), archive, archiveRecovery)).rejects.toThrow();
        for (const invalid of [[], [source[0], source[0]], [document(10, null)],
            [document(11, "", { note: "retain this" })], [{ ...source[0], id: "wrong" }]]) {
            await expect(prepareArchive(invalid, empty, archiveKey)).rejects.toThrow();
        }
        await expect(prepareArchive(source, snapshot, key)).rejects.toThrow();
    });
});
