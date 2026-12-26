/* global globalThis */
import { argon2id } from "hash-wasm";

// V1 fixes all algorithms and costs. A file cannot choose its own KDF parameters.
const VERSION = 1;
const RECOVERY_PREFIX = "diary-v1-";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const random = (size) => globalThis.crypto.getRandomValues(new Uint8Array(size));

function encode(bytes) {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(binary);
}

function check(valid) {
    if (!valid) throw new Error("Invalid or incomplete diary");
}

function decode(value, length) {
    check(typeof value === "string");
    const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
    check((!length || bytes.length === length) && encode(bytes) === value);
    return bytes;
}

async function importKey(bytes) {
    check(bytes.length === 32);
    return globalThis.crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
        "encrypt", "decrypt",
    ]);
}

async function passwordKey(password, salt) {
    check(typeof password === "string" && password.length > 0);
    const bytes = await argon2id({
        password: encoder.encode(password),
        salt: decode(salt, 16),
        memorySize: 65536,
        iterations: 3,
        parallelism: 1,
        hashLength: 32,
        outputType: "binary",
    });
    try {
        return await importKey(bytes);
    } finally {
        bytes.fill(0);
    }
}

function recoveryKey(secret) {
    const value = secret.trim();
    check(value.startsWith(RECOVERY_PREFIX));
    return importKey(decode(value.slice(RECOVERY_PREFIX.length), 32));
}

function params(iv, context) {
    return {
        name: "AES-GCM",
        iv,
        additionalData: encoder.encode(JSON.stringify(["diary", VERSION, ...context])),
    };
}

async function encrypt(key, bytes, context) {
    const iv = random(12);
    const result = await globalThis.crypto.subtle.encrypt(params(iv, context), key, bytes);
    return { iv: encode(iv), data: encode(new Uint8Array(result)) };
}

async function decrypt(key, box, context) {
    const result = await globalThis.crypto.subtle.decrypt(
        params(decode(box.iv, 12), context), key, decode(box.data)
    );
    return new Uint8Array(result);
}

async function wrapPassword(id, password, raw) {
    check(typeof password === "string" && password.trim().length >= 15);
    const salt = encode(random(16));
    const key = await passwordKey(password, salt);
    return { salt, ...await encrypt(key, raw, [id, "password"]) };
}

// Authenticate the complete index and both key wrappers. Each entry's GCM tag
// separately authenticates its content, vault ID and day. No silent omissions.
function manifest({ id, password, recovery, entries }) {
    return [
        id, "manifest", password.salt, password.iv, password.data,
        recovery.iv, recovery.data, entries.map(({ day, iv }) => [day, iv]),
    ];
}

async function sign(snapshot, key) {
    const proof = await encrypt(key, new Uint8Array(), manifest(snapshot));
    return { ...snapshot, proof };
}

function fields(obj, names) {
    check(obj && typeof obj === "object" && !Array.isArray(obj));
    check(Object.keys(obj).length === names.length && names.every(
        (name) => Object.prototype.hasOwnProperty.call(obj, name)
    ));
}

function validate(snapshot) {
    fields(snapshot, ["version", "id", "password", "recovery", "entries", "proof"]);
    check(snapshot.version === VERSION && Array.isArray(snapshot.entries));
    decode(snapshot.id, 16);
    fields(snapshot.password, ["salt", "iv", "data"]);
    decode(snapshot.password.salt, 16);
    fields(snapshot.recovery, ["iv", "data"]);
    fields(snapshot.proof, ["iv", "data"]);
    for (const box of [snapshot.password, snapshot.recovery, snapshot.proof]) {
        decode(box.iv, 12);
        decode(box.data, box === snapshot.proof ? 16 : 48);
    }
    const days = new Set();
    for (const entry of snapshot.entries) {
        fields(entry, ["day", "iv", "data"]);
        check(Number.isSafeInteger(entry.day) && Math.abs(entry.day) <= 100000000);
        check(!days.has(entry.day) && typeof entry.data === "string");
        decode(entry.iv, 12);
        days.add(entry.day);
    }
}

export async function createVault(password) {
    const id = encode(random(16));
    const raw = random(32);
    const secret = RECOVERY_PREFIX + encode(random(32));
    try {
        const snapshot = await sign({
            version: VERSION,
            id,
            password: await wrapPassword(id, password, raw),
            recovery: await encrypt(await recoveryKey(secret), raw, [id, "recovery"]),
            entries: [],
        }, await importKey(raw));
        await unlock(snapshot, { type: "password", value: password });
        return { snapshot, secret };
    } finally {
        raw.fill(0);
    }
}

async function unwrap(snapshot, credential) {
    validate(snapshot);
    const { id, password, recovery } = snapshot;
    if (credential.type === "recovery") {
        return decrypt(await recoveryKey(credential.value), recovery, [id, "recovery"]);
    }
    check(credential.type === "password");
    const key = await passwordKey(credential.value, password.salt);
    return decrypt(key, password, [id, "password"]);
}

async function verify(snapshot, raw) {
    const key = await importKey(raw);
    await decrypt(key, snapshot.proof, manifest(snapshot));
    return key;
}

export async function unlock(snapshot, credential) {
    const raw = await unwrap(snapshot, credential);
    try {
        return await verify(snapshot, raw);
    } finally {
        raw.fill(0);
    }
}

export async function changePassword(snapshot, credential, password) {
    const raw = await unwrap(snapshot, credential);
    try {
        const key = await verify(snapshot, raw);
        const wrapped = await wrapPassword(snapshot.id, password, raw);
        const next = await sign({ ...snapshot, password: wrapped }, key);
        await unlock(next, { type: "password", value: password });
        return next;
    } finally {
        raw.fill(0);
    }
}

async function encryptEntry(id, key, day, content) {
    check(Number.isSafeInteger(day) && Math.abs(day) <= 100000000 && typeof content === "string");
    const bytes = encoder.encode(JSON.stringify(content));
    return { day, ...await encrypt(key, bytes, [id, "entry", day]) };
}

export async function saveDay(snapshot, key, day, content) {
    await decrypt(key, snapshot.proof, manifest(snapshot));
    const entries = snapshot.entries.filter((entry) => entry.day !== day);
    entries.push(await encryptEntry(snapshot.id, key, day, content));
    entries.sort((a, b) => b.day - a.day);
    return sign({ ...snapshot, entries }, key);
}

// First encrypted copy of an existing diary. Never merge into an occupied vault.
export async function encryptArchive(snapshot, key, records) {
    check(snapshot.entries.length === 0 && records.length > 0);
    await decrypt(key, snapshot.proof, manifest(snapshot));
    const entries = [];
    const days = new Set();
    for (const { day, content } of records) {
        check(!days.has(day));
        days.add(day);
        entries.push(await encryptEntry(snapshot.id, key, day, content));
    }
    entries.sort((a, b) => b.day - a.day);
    return sign({ ...snapshot, entries }, key);
}

export async function readDays(snapshot, key) {
    validate(snapshot);
    await decrypt(key, snapshot.proof, manifest(snapshot));
    const records = [];
    for (const entry of snapshot.entries) {
        const bytes = await decrypt(key, entry, [snapshot.id, "entry", entry.day]);
        const content = JSON.parse(decoder.decode(bytes));
        check(typeof content === "string");
        records.push({ day: entry.day, content });
    }
    return records;
}

export async function openBackup(text, credential) {
    const snapshot = JSON.parse(text);
    const key = await unlock(snapshot, credential);
    const records = await readDays(snapshot, key);
    return { snapshot, key, records };
}
