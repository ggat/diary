/** @jest-environment node */
/* global globalThis */
import { readFileSync } from "fs";
import { runInNewContext } from "vm";
import { webcrypto, createHash } from "crypto";
import { atob, btoa } from "buffer";
import { createVault, openBackup, saveDay, unlock } from "../crypto";
import { header } from "../firestoreStore";

Object.assign(globalThis, { crypto: webcrypto, atob, btoa });
const template = readFileSync(__dirname + "/Code.gs", "utf8");
const password = { type: "password", value: "synthetic test credentials" };
const archive = "a".repeat(20);
const owner = "owner@example.com";
const root = "projects/demo-diary/databases/(default)/documents/vaults/test-owner";
const statusPath = "/backupStatus/monthly";
const days = "/archives/" + archive + "/days";
let snapshot, secret;

beforeAll(async () => {
    const setup = await createVault(password.value);
    secret = setup.secret;
    const key = await unlock(setup.snapshot, password);
    snapshot = await saveDay(setup.snapshot, key, 102, "synthetic first entry");
    snapshot = await saveDay(snapshot, key, 107, "synthetic second entry");
});

function fields(value) {
    return Object.fromEntries(Object.entries(value).map(([name, item]) => [name,
        typeof item === "number" ? { integerValue: String(item) } :
        typeof item === "object" ? { mapValue: { fields: fields(item) } } : { stringValue: item },
    ]));
}

// Run the exact installable source against synthetic Firestore pages and in-memory Drive files.
function simulate() {
    const props = new Map();
    const triggers = [];
    const files = new Map();
    const state = { month: "2025-01", props, triggers, files, writes: [], status: null, revision: 0 };
    const response = (data, code = 200) => ({
        getResponseCode: () => code, getContentText: () => JSON.stringify(data),
    });
    const fetch = (url, options) => {
        const path = url.replace("https://firestore.googleapis.com/v1/" + root, "");
        if (options.method === "patch") {
            if (state.reportUnavailable) throw new Error("offline");
            state.writes.push(path);
            state.status = JSON.parse(options.payload).fields;
            return response({ fields: state.status });
        }
        if (path === statusPath) return response({ fields: state.status }, state.status ? 200 : 404);
        if (path === "") return response({
            name: root, updateTime: state.stale ? String(++state.revision) : "fixed",
            fields: fields(header(snapshot, archive)),
        });
        const first = path === days + "?pageSize=40";
        if (!first && path !== days + "?pageSize=40&pageToken=next") throw new Error("Unexpected read");
        const entry = snapshot.entries[first ? 1 : 0];
        const data = fields(entry);
        if (state.extra) data.extra = { stringValue: "private server field" };
        return response({
            documents: [{ name: root + days + "/" + entry.day, fields: data }],
            nextPageToken: first && !state.partial ? "next" : undefined,
        });
    };
    const Drive = { Files: {
        create(data, blob) {
            const id = "file_" + files.size;
            const file = { ...data, id, ownedByMe: true, shared: false, createdTime: state.month + "-01T08:00:00Z" };
            if (blob) {
                file.bytes = blob.getBytes();
                file.size = String(file.bytes.length);
                file.sha256Checksum = state.badHash ? "wrong" : createHash("sha256").update(file.bytes).digest("hex");
            }
            files.set(id, file);
            return file;
        },
        get: id => files.get(id),
        list: () => ({ files: state.delayedListing ? [] : Array.from(files.values()) }),
        update(data, id) {
            if (data.name && state.renameFailure) throw new Error("interrupted");
            const file = Object.assign(files.get(id), data);
            if (data.name && state.lostResponse) throw new Error("interrupted after rename");
            return file;
        },
    } };
    const ScriptApp = {
        AuthMode: { FULL: "FULL" },
        requireAllScopes(mode) {
            if (mode !== this.AuthMode.FULL) throw new Error("Unexpected authorization mode");
            if (state.missingConsent) throw new Error("Authorization prompt");
        },
        getOAuthToken: () => "synthetic-token",
        getProjectTriggers: () => triggers,
        deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
        newTrigger: name => ({
            getHandlerFunction: () => name,
            timeBased() { return this; },
            onMonthDay(day) { this.day = day; return this; },
            atHour(hour) { this.hour = hour; return this; },
            inTimezone(zone) { this.zone = zone; return this; },
            create() { triggers.push(this); },
        }),
    };
    const config = { uid: "test-owner", project: "demo-diary", vault: snapshot.id, minimum: 2, owner };
    const api = runInNewContext(template + "\n({install, monthlyBackup, stop, keepMonths_})", {
        __DIARY_CONFIG__: config, ScriptApp, Drive, UrlFetchApp: { fetch },
        Session: { getEffectiveUser: () => ({ getEmail: () => owner }), getScriptTimeZone: () => "America/New_York" },
        PropertiesService: { getScriptProperties: () => ({
            getProperty: k => props.get(k), setProperty: (k, v) => props.set(k, v),
        }) },
        LockService: { getScriptLock: () => ({ tryLock: () => !state.busy, releaseLock() {} }) },
        Utilities: {
            getUuid: () => "test-job", formatDate: () => state.month,
            newBlob: text => ({ getBytes: () => Buffer.from(text) }),
            DigestAlgorithm: { SHA_256: "sha256" },
            computeDigest: (alg, bytes) => Array.from(createHash(alg).update(bytes).digest()),
        },
    });
    return { api, state, copies: () => Array.from(files.values()).filter(f => f.bytes && !f.trashed) };
}

test("missing consent prompts before setup and install can be retried after approval", () => {
    const { api, state, copies } = simulate();
    state.missingConsent = true;
    expect(api.install).toThrow("Authorization prompt");
    expect(state.triggers).toHaveLength(0);
    expect(state.files.size).toBe(0);
    expect(state.writes).toHaveLength(0);

    state.missingConsent = false;
    api.install();
    expect(state.triggers).toHaveLength(1);
    expect(copies()).toHaveLength(1);
    expect(state.status.state.stringValue).toBe("active");
});

test("installation creates one monthly trigger, a restorable file and only a status write", async () => {
    const { api, state, copies } = simulate();
    api.install();
    api.install();
    api.monthlyBackup();
    expect(state.triggers).toHaveLength(1);
    expect(state.triggers[0]).toMatchObject({ day: 1, hour: 3, zone: "America/New_York" });
    expect(copies()).toHaveLength(1);
    const text = copies()[0].bytes.toString();
    expect(JSON.parse(text)).toEqual(snapshot);
    for (const value of ["synthetic", secret, password.value]) expect(text).not.toContain(value);
    for (const credential of [password, { type: "recovery", value: secret }]) {
        expect((await openBackup(text, credential)).records.map(record => record.day)).toEqual([107, 102]);
    }
    expect(new Set(state.writes)).toEqual(new Set([statusPath]));
    expect(state.status.state.stringValue).toBe("active");
    expect(state.status.lastSuccess.timestampValue).toBe("2025-01-01T08:00:00Z");
    api.stop();
    expect(state.triggers).toHaveLength(0);
    expect(state.status.state.stringValue).toBe("stopped");
    expect(copies()).toHaveLength(1);
});

test.each(["stop", "install", "monthlyBackup"])("a busy script reports %s could not run", (mode) => {
    const { api, state, copies } = simulate();
    api.install();
    state.busy = true;
    state.month = "2025-02";
    expect(api[mode]).toThrow(/running/);
    expect(state.writes).toHaveLength(1);
    expect(state.triggers).toHaveLength(1);
    expect(copies()).toHaveLength(1);
    state.busy = false;
    api.stop();
    expect(state.triggers).toHaveLength(0);
    expect(state.status.state.stringValue).toBe("stopped");
});

test("a changed file under this month's final name blocks a duplicate without altering it", () => {
    const { api, state, copies } = simulate();
    api.install();
    const original = copies()[0];
    original.sha256Checksum = "changed";
    expect(api.install).toThrow(/needs attention/);
    expect(state.status.state.stringValue).toBe("failed");
    expect(copies()).toEqual([original]);
    expect(original.name).toBe("2025-01.enc");
    original.name = "preserved-original.enc";
    api.install();
    expect(copies().map(f => f.name)).toEqual(["preserved-original.enc", "2025-01.enc"]);
    expect(original.sha256Checksum).toBe("changed");
});

test("updating an installed script reuses the previous verified monthly file", () => {
    const { api, state, copies } = simulate();
    api.install();
    const [original] = copies();
    state.props.delete("lastUpload");
    api.install();
    state.delayedListing = true;
    api.install();
    expect(copies()).toEqual([original]);
    expect(state.triggers).toHaveLength(1);
});

test("retrying a pause after a failed status write never re-enables the trigger", () => {
    const { api, state, copies } = simulate();
    api.install();
    state.reportUnavailable = true;
    expect(api.stop).toThrow(/run stop again/);
    expect(state.triggers).toHaveLength(0);
    state.reportUnavailable = false;
    api.stop();
    expect(state.status.state.stringValue).toBe("stopped");
    expect(state.triggers).toHaveLength(0);
    expect(copies()).toHaveLength(1);
});

test.each([true, false])("a delayed listing cannot duplicate the verified backup (lost response %s)", (lost) => {
    const { api, state, copies } = simulate();
    state.lostResponse = lost;
    if (lost) expect(api.install).toThrow(/needs attention/);
    else api.install();
    state.lostResponse = false;
    state.delayedListing = true;
    api.install();
    expect(copies().map(file => file.name)).toEqual(["2025-01.enc"]);
    expect(state.status.state.stringValue).toBe("active");
    state.delayedListing = false;
    state.month = "2025-02";
    api.monthlyBackup();
    expect(copies().map(file => file.name)).toEqual(["2025-01.enc", "2025-02.enc"]);
});

test.each(["badHash", "renameFailure", "stale", "extra", "partial"])("fails closed on %s and keeps the previous success", flag => {
    const { api, state, copies } = simulate();
    api.install();
    state.month = "2025-02";
    state[flag] = true;
    expect(api.monthlyBackup).toThrow(/needs attention/);
    expect(state.status.state.stringValue).toBe("failed");
    expect(state.status.lastSuccess.timestampValue).toBe("2025-01-01T08:00:00Z");
    expect(copies()[0].name).toBe("2025-01.enc");
    const pending = flag === "badHash" || flag === "renameFailure";
    expect(copies()).toHaveLength(pending ? 2 : 1);
    if (pending) expect(copies()[1].name).toMatch(/\.pending$/);
    state[flag] = false;
    api.install();
    expect(state.triggers).toHaveLength(1);
    expect(copies().filter(file => file.name === "2025-02.enc")).toHaveLength(1);
    if (pending) expect(copies()[1].name).toMatch(/\.pending$/);
    expect(state.status.lastSuccess.timestampValue).toBe("2025-02-01T08:00:00Z");
});

test("retention keeps 12 monthly successes, the first of each year, manual and altered files", () => {
    const { api, state, copies } = simulate();
    state.month = "2025-11";
    api.install();
    state.files.set("manual", { id: "manual", name: "2025-10.enc", ownedByMe: true });
    state.month = "2025-12";
    api.monthlyBackup();
    const changed = copies()[1];
    changed.sha256Checksum = "modified outside the app";
    for (const year of ["2026", "2027", "2028"]) {
        for (let i = 1; i <= 12; i++) {
            state.month = year + "-" + String(i).padStart(2, "0");
            api.monthlyBackup();
        }
    }
    expect(copies().map(f => f.name)).toEqual([
        "2025-11.enc", "2025-12.enc", "2026-01.enc", "2027-01.enc",
        ...Array.from({ length: 12 }, (_, i) => "2028-" + String(i + 1).padStart(2, "0") + ".enc"),
    ]);
    expect(state.files.get("manual").trashed).toBeUndefined();
    const old = copies().find(f => f.name === "2028-02.enc");
    state.month = "2029-03";
    state.badHash = true;
    expect(api.monthlyBackup).toThrow();
    expect(old.trashed).toBeUndefined();
});
