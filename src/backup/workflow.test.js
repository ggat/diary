/** @jest-environment node */
/* global globalThis */
import { webcrypto } from "crypto";
import { serialize, deserialize } from "v8";
import { atob, btoa } from "buffer";
import { createVault } from "../vault/crypto";
import { createCopy, verifyCopies } from "./workflow";

Object.assign(globalThis, {
    crypto: webcrypto, atob, btoa,
    DOMException: class DOMException extends Error {},
    structuredClone: (value) => deserialize(serialize(value)),
});
require("fake-indexeddb/auto");

const password = "disposable synthetic test password";
const docs = Array.from({ length: 1000 }, (_, i) => ({
    id: String(30000 + i),
    data: () => ({ day: 30000 + i, content: i % 7 ? "generated sample 🔒 ქართული\t" + i + "\r\n " : "" }),
}));
let snapshot, secret, text;
beforeAll(async () => {
    ({ snapshot, secret } = await createVault(password));
    text = await createCopy({ read: async () => docs }, snapshot, secret);
});

test("two independent fresh restores preserve all 1,000 records and clean up only scratch databases", async () => {
    const source = { read: jest.fn(async () => [...docs].reverse()) };
    const before = await indexedDB.databases();
    expect(text).not.toContain("generated sample");
    expect(text).not.toContain(password);
    expect(text).not.toContain(secret);
    const spy = jest.spyOn(indexedDB, "open");
    try {
        expect(await verifyCopies(source, text, password, secret, text)).toBe(1000);
        const names = spy.mock.calls.map(([name]) => name);
        expect(new Set(names).size).toBe(2);
        expect(names.every((name) => name.startsWith("diary-restore-test-"))).toBe(true);
        expect(await indexedDB.databases()).toEqual(before);
        expect(source.read).toHaveBeenCalledTimes(1);
    } finally {
        spy.mockRestore();
    }
}, 15000);

test("credentials and actual downloaded file must match before rereading the source", async () => {
    const source = { read: jest.fn() };
    await expect(createCopy(source, snapshot, "wrong")).rejects.toThrow(/recovery file/);
    await expect(verifyCopies(source, text, "wrong", secret)).rejects.toThrow(/master password/);
    await expect(verifyCopies(source, text, password, "wrong")).rejects.toThrow(/recovery file/);
    await expect(verifyCopies(source, text.slice(0, -5), password, secret, text)).rejects.toThrow(/exact/);
    expect(source.read).not.toHaveBeenCalled();
    expect(await indexedDB.databases()).toHaveLength(0);
});

test("modified source or unreadable record never receives a successful verification", async () => {
    const changed = [...docs];
    changed[0] = { id: "30000", data: () => ({ day: 30000, content: "modified" }) };
    await expect(verifyCopies({ read: async () => changed }, text, password, secret)).rejects.toThrow(/doesn’t match/);
    const invalid = { read: async () => [{ id: "1", data: () => ({ day: 1, unexpected: "example" }) }] };
    await expect(createCopy(invalid, snapshot, secret)).rejects.toThrow(/preserve every record/);
    await expect(createCopy({ read: async () => [] }, snapshot, secret)).rejects.toThrow(/preserve every record/);
    const failed = { read: async () => { throw new Error("sensitive SDK detail"); } };
    await expect(createCopy(failed, snapshot, secret)).rejects.toThrow(/^Couldn’t read the complete diary. Check your connection and account access.$/);
});
