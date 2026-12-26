import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TextEncoder, TextDecoder } from "util";
import { webcrypto } from "crypto";
import { IDLE_MS } from "./useIdleLock";

Object.assign(window, { TextEncoder, TextDecoder });
Object.defineProperty(window, "crypto", { value: webcrypto });
jest.mock("../bootstrap", () => ({ auth: {}, ui: { start: jest.fn() } }));
jest.mock("../firebaseConfig", () => ({ ownerEmail: "test@example.com" }));
jest.mock("./firestoreStore", () => ({ firestoreStore: jest.fn() }));
jest.mock("../SignInAnimation", () => () => null);
require("firebase/compat/auth");
const AuthContext = require("../contexts/AuthContext").default;
const Front = require("../Front").default;
const { firestoreStore } = require("./firestoreStore");
const Vault = require("./Vault").default;
const { createVault, openBackup } = require("./crypto");

const password = "a synthetic passphrase";
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const waitForEntry = () => screen.findByLabelText("Diary entry", {}, { timeout: 3500 });

function memoryStore() {
    let data;
    return {
        exists: jest.fn(async () => data !== undefined),
        read: async () => data,
        commit: jest.fn(async (before, next) => { data = next; }),
    };
}

function lastDownload() {
    const reader = new FileReader();
    return new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsText(URL.createObjectURL.mock.calls.at(-1)[0]);
    });
}

function changePasswordTo(nextPassword) {
    click("Change password");
    fill("Master password", password);
    fill("New master password", nextPassword);
    fill("Confirm password", nextPassword);
    click("Save new password");
}

async function setup(store, authorizeDrive) {
    render(<Vault store={store} authorizeDrive={authorizeDrive} />);
    await screen.findByText("Set up your private diary");
    fill("New master password", password);
    fill("Confirm password", password);
    click("Continue");
    await screen.findByText("Save your recovery key", {}, { timeout: 3500 });
    click("Download recovery key");
    const secret = await lastDownload();
    expect(store.commit).not.toHaveBeenCalled();
    fill("Recovery key", secret);
    click("Confirm and open diary");
    await waitForEntry();
    return secret;
}

beforeEach(() => {
    URL.createObjectURL = jest.fn(() => "blob:preview");
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

test("unlock is next after the password and secondary options never submit the form", async () => {
    const store = memoryStore();
    const signOut = jest.fn();
    await store.commit(undefined, (await createVault(password)).snapshot);
    render(<Vault store={store} signOut={signOut} />);
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    const input = await screen.findByLabelText("Master password");
    const unlock = screen.getByRole("button", { name: "Unlock diary" });
    const options = screen.getByRole("button", { name: "More options" });
    expect(screen.getAllByRole("button")).toEqual([unlock, options]);
    expect(options).toHaveAttribute("aria-expanded", "false");
    userEvent.type(input, password);
    userEvent.tab();
    expect(unlock).toHaveFocus();
    click("More options");
    expect(options).toHaveAttribute("aria-expanded", "true");
    click("Sign out");
    expect(signOut).toHaveBeenCalledTimes(1);
    click("More options");
    expect(input).toHaveValue(password);
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    click("More options");
    click("Use recovery key");
    expect(screen.getByLabelText("Recovery key")).toHaveValue("");
    click("Use master password");
    expect(screen.getAllByRole("button")).toHaveLength(2);
    userEvent.type(screen.getByLabelText("Master password"), password + "{enter}");
    expect(await waitForEntry()).toBeInTheDocument();
});

test("one-time setup, rapid edits, lock, recovery and password unlock", async () => {
    const store = memoryStore();
    const secret = await setup(store);
    fill("Diary entry", "draft");
    fill("Diary entry", "final version");
    await screen.findByText("Saved");
    const text = JSON.stringify(await store.read());
    expect(text).not.toContain("final version");
    expect((await openBackup(text, { type: "recovery", value: secret })).records[0].content)
        .toBe("final version");
    click("Lock");
    await screen.findByText("Diary locked");
    expect(screen.queryByLabelText("Diary entry")).toBeNull();
    click("More options");
    click("Use recovery key");
    fill("Recovery key", secret);
    fill("New master password", password + "2");
    fill("Confirm password", password + "2");
    click("Reset password and unlock");
    expect(await waitForEntry()).toHaveValue("final version");
    click("Lock");
    await screen.findByText("Diary locked");
    fill("Master password", password + "2");
    click("Unlock diary");
    expect(await waitForEntry()).toHaveValue("final version");
});

test("immediate backups use the committed password change without reopening settings", async () => {
    const store = { ...memoryStore(), remote: true };
    const secret = await setup(store);
    const before = await store.read();
    const nextPassword = password + " changed";
    click("Privacy & backups");
    store.commit.mockRejectedValueOnce(new Error("offline"));
    changePasswordTo(nextPassword);
    await screen.findByText(/Password change failed/, {}, { timeout: 3500 });
    expect(await store.read()).toEqual(before);
    click("Save new password");
    await screen.findByText(/Password changed/, {}, { timeout: 3500 });
    click("Download encrypted backup");
    const file = await lastDownload();
    expect(JSON.parse(file)).toEqual(await store.read());
    await expect(openBackup(file, { type: "password", value: nextPassword })).resolves.toBeDefined();
    await expect(openBackup(file, { type: "recovery", value: secret })).resolves.toBeDefined();
    await expect(openBackup(file, { type: "password", value: password })).rejects.toThrow();
}, 10000);

test("failed writes stay visibly unsaved and offer an encrypted copy", async () => {
    const store = memoryStore();
    await setup(store);
    store.commit.mockRejectedValueOnce(new Error("Quota"));
    fill("Diary entry", "keep this edit");
    await screen.findByText("Unsaved");
    expect(screen.getByText("Download unsaved copy")).toBeEnabled();
    expect(screen.getByText("Lock")).toBeDisabled();
    expect((await store.read()).entries).toHaveLength(0);
    click("Retry save");
    await waitFor(() => expect(screen.getByText("Lock")).toBeEnabled());
    expect((await store.read()).entries).toHaveLength(1);
});

test("idle timeout clears the unlocked editor after the last activity", async () => {
    jest.useFakeTimers();
    await setup(memoryStore());
    act(() => jest.advanceTimersByTime(IDLE_MS - 1000));
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    act(() => jest.advanceTimersByTime(1001));
    expect(screen.getByLabelText("Diary entry")).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(IDLE_MS));
    expect(await screen.findByText("Diary locked")).toBeInTheDocument();
});

test("a password change still being prepared at idle lock cannot start a write later", async () => {
    jest.useFakeTimers();
    const store = { ...memoryStore(), remote: true };
    await setup(store);
    const before = await store.read();
    let finish;
    jest.spyOn(require("./crypto"), "changePassword").mockImplementation(
        () => new Promise((resolve) => { finish = resolve; })
    );
    click("Privacy & backups");
    changePasswordTo(password + " changed");
    act(() => jest.advanceTimersByTime(IDLE_MS));
    await screen.findByText("Diary locked");
    await act(async () => finish(before));
    expect(store.commit).toHaveBeenCalledTimes(1);
});

test("idle locked forms clear repeatedly without loading entries until unlock", async () => {
    const store = memoryStore();
    await store.commit(undefined, (await createVault(password)).snapshot);
    const read = jest.spyOn(store, "read");
    jest.useFakeTimers();
    render(<Vault store={store} />);
    await screen.findByText("Diary locked");
    for (let i = 0; i < 3; i++) {
        fill("Master password", "synthetic input");
        if (i === 1) {
            click("More options");
            click("Use recovery key");
            fill("Recovery key", "synthetic key");
        }
        act(() => jest.advanceTimersByTime(IDLE_MS));
        expect(screen.getByLabelText("Master password")).toHaveValue("");
    }
    expect(store.exists).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    fill("Master password", password);
    click("Unlock diary");
    await waitForEntry();
    expect(read).toHaveBeenCalledTimes(1);
});

test("a failed or expired unlock read cannot open a previously loaded vault", async () => {
    const { snapshot, secret } = await createVault(password);
    const store = memoryStore();
    await store.commit(undefined, snapshot);
    let finishRead;
    store.read = jest.fn().mockRejectedValueOnce(new Error("offline"))
        .mockImplementationOnce(() => new Promise((resolve) => { finishRead = resolve; }));
    jest.useFakeTimers();
    render(<Vault store={store} />);
    await screen.findByText("Diary locked");
    fill("Master password", password);
    click("Unlock diary");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t unlock");
    click("More options");
    click("Use recovery key");
    fill("Recovery key", secret);
    fill("New master password", password);
    fill("Confirm password", password);
    click("Reset password and unlock");
    act(() => jest.advanceTimersByTime(IDLE_MS));
    await act(async () => finishRead(snapshot));
    expect(screen.getByLabelText("Master password")).toHaveValue("");
    expect(screen.queryByLabelText("Diary entry")).toBeNull();
    expect(store.commit).toHaveBeenCalledTimes(1);
});

test("an idle lock retains an encrypted rescue copy when storage is unavailable", async () => {
    jest.useFakeTimers();
    const store = memoryStore();
    const secret = await setup(store);
    store.commit.mockRejectedValue(new Error("Storage unavailable"));
    fill("Diary entry", "last unsaved edit");
    await screen.findByText("Unsaved");
    act(() => jest.advanceTimersByTime(IDLE_MS));
    await screen.findByText("Diary locked");
    click("Save emergency backup 1");
    const text = await lastDownload();
    expect(text).not.toContain("last unsaved edit");
    const result = await openBackup(text, { type: "recovery", value: secret });
    expect(result.records[0].content).toBe("last unsaved edit");
});

test("a missing production vault never offers empty setup or a fallback editor", async () => {
    const store = { ...memoryStore(), remote: true, canCreate: false };
    render(<Vault store={store} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("paused");
    expect(screen.queryByText("Continue")).toBeNull();
    expect(screen.queryByLabelText("Diary entry")).toBeNull();
    expect(store.commit).not.toHaveBeenCalled();
});

test("timeline saves all edited days together and excludes plaintext exports", async () => {
    const store = { ...memoryStore(), remote: true };
    const secret = await setup(store);
    const fields = screen.getAllByRole("textbox");
    expect(fields).toHaveLength(4);
    expect(screen.queryByText("Export")).toBeNull();
    fireEvent.change(fields[0], { target: { value: "synthetic first day" } });
    fireEvent.change(fields[1], { target: { value: "synthetic other day" } });
    const privacy = screen.getByRole("button", { name: "Privacy & backups" });
    expect(privacy).toBeDisabled();
    await waitFor(() => expect(privacy).toBeEnabled(), { timeout: 4000 });
    const text = JSON.stringify(await store.read());
    expect(text).not.toContain("synthetic");
    const { records } = await openBackup(text, { type: "recovery", value: secret });
    expect(records.map((record) => record.content)).toEqual(["synthetic first day", "synthetic other day"]);
    click("Privacy & backups");
    expect(screen.getByText("Download encrypted backup")).toBeEnabled();
    expect(screen.queryByText("Back up now")).toBeNull();
    expect(screen.queryByText("Download recovery key")).toBeNull();
});

test("manual Drive backup immediately after a password change sends the new encrypted revision", async () => {
    const store = { ...memoryStore(), remote: true };
    let approve;
    const authorize = jest.fn(() => new Promise((resolve) => { approve = resolve; }));
    const secret = await setup(store, authorize);
    fill("Diary entry", "synthetic private text");
    expect(screen.getByRole("button", { name: "Privacy & backups" })).toBeDisabled();
    await screen.findByText("Saved", {}, { timeout: 3500 });
    click("Privacy & backups");
    const nextPassword = password + " updated";
    changePasswordTo(nextPassword);
    await screen.findByText(/Password changed/, {}, { timeout: 3500 });
    expect(authorize).not.toHaveBeenCalled();
    const original = window.fetch;
    let uploaded;
    window.fetch = jest.fn()
        .mockResolvedValueOnce({ ok: true, headers: {
            get: () => "https://www.googleapis.com/upload/drive/v3/files?upload_id=test",
        } })
        .mockImplementationOnce(async (url, { body }) => {
            uploaded = new TextDecoder().decode(body);
            return { ok: true, json: async () => ({ id: "created-file" }) };
        })
        .mockImplementationOnce(async () => ({
            ok: true, arrayBuffer: async () => new TextEncoder().encode(uploaded).buffer,
        }));
    try {
        click("Back up now");
        expect(screen.getByText("Back up now")).toBeDisabled();
        expect(screen.getByText("Change password")).toBeDisabled();
        expect(screen.getByText("Download encrypted backup")).toBeEnabled();
        click("Back up now");
        expect(authorize).toHaveBeenCalledTimes(1);
        expect(window.fetch).not.toHaveBeenCalled();
        await act(async () => approve("synthetic-token"));
        expect(await screen.findByRole("link", { name: "View in Drive" }))
            .toHaveAttribute("href", "https://drive.google.com/file/d/created-file/view");
        expect(window.fetch).toHaveBeenCalledTimes(3);
        expect(window.fetch.mock.calls[2][0]).toBe("https://www.googleapis.com/drive/v3/files/created-file?alt=media");
        expect(uploaded).toEqual(JSON.stringify(await store.read()));
        for (const value of [password, secret, "synthetic-token", "synthetic private text"]) {
            expect(uploaded).not.toContain(value);
        }
        for (const credential of [{ type: "recovery", value: secret }, { type: "password", value: nextPassword }]) {
            const backup = await openBackup(uploaded, credential);
            expect(backup.records[0].content).toBe("synthetic private text");
        }
        expect(screen.getByText("Back up now")).toBeEnabled();
        expect(store.commit).toHaveBeenCalledTimes(3);
    } finally {
        window.fetch = original;
    }
}, 10000);

test("denied, cancelled, stale and corrupted backups never start an upload", async () => {
    const store = memoryStore();
    let approve;
    const authorize = jest.fn().mockRejectedValueOnce(new Error("private details"))
        .mockImplementationOnce(() => new Promise((resolve) => { approve = resolve; }))
        .mockResolvedValue("synthetic-token");
    await setup(store, authorize);
    const snapshot = await store.read();
    store.read = jest.fn()
        .mockResolvedValueOnce({ ...snapshot, proof: { ...snapshot.proof, data: "newer" } })
        .mockResolvedValueOnce({ ...snapshot, unexpected: "invalid" });
    const original = window.fetch;
    window.fetch = jest.fn();
    try {
        click("Privacy & backups");
        click("Back up now");
        expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t connect");
        expect(screen.queryByText(/private details/)).toBeNull();
        click("Back up now");
        click("Cancel");
        await act(async () => approve("synthetic-token"));
        expect(store.read).not.toHaveBeenCalled();
        click("Back up now");
        expect(await screen.findByText(/saved diary has changed/)).toBeInTheDocument();
        click("Back up now");
        expect(await screen.findByText(/Couldn’t verify the saved diary/)).toBeInTheDocument();
        expect(window.fetch).not.toHaveBeenCalled();
        expect(screen.getByText("Back to diary")).toBeEnabled();
    } finally {
        window.fetch = original;
    }
});

test("idle lock aborts an in-flight Drive backup", async () => {
    jest.useFakeTimers();
    await setup(memoryStore(), async () => "synthetic-token");
    const original = window.fetch;
    window.fetch = jest.fn(() => new Promise(() => {}));
    try {
        click("Privacy & backups");
        click("Back up now");
        await waitFor(() => expect(window.fetch).toHaveBeenCalledTimes(1));
        const { signal } = window.fetch.mock.calls[0][1];
        expect(signal.aborted).toBe(false);
        act(() => jest.advanceTimersByTime(IDLE_MS));
        await screen.findByText("Diary locked");
        expect(signal.aborted).toBe(true);
    } finally {
        window.fetch = original;
    }
});

test("a failed server read keeps the diary closed", async () => {
    const store = { ...memoryStore(), remote: true, exists: async () => { throw new Error("offline"); } };
    const signOut = jest.fn();
    render(<Vault store={store} signOut={signOut} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Can’t read");
    expect(screen.queryByText("Continue")).toBeNull();
    expect(screen.queryByLabelText("Diary entry")).toBeNull();
    click("Sign out");
    expect(signOut).toHaveBeenCalledTimes(1);
});

test.each(["idle", "manual"])("a stalled network save allows %s lock and rescue of the latest edit", async (mode) => {
    jest.useFakeTimers();
    const store = { ...memoryStore(), remote: true };
    const secret = await setup(store);
    store.commit.mockImplementation(() => new Promise(() => {}));
    fill("Diary entry", "synthetic pending edit");
    act(() => jest.advanceTimersByTime(750));
    await waitFor(() => expect(store.commit).toHaveBeenCalledTimes(2));
    fill("Diary entry", "synthetic latest edit");
    if (mode === "manual") {
        click("Lock");
        expect(screen.queryByLabelText("Diary entry")).toBeNull();
        act(() => jest.advanceTimersByTime(1000));
    } else {
        act(() => jest.advanceTimersByTime(IDLE_MS));
    }
    await screen.findByText("Diary locked");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    await screen.findByText("Save emergency backup 1");
    click("Save emergency backup 1");
    const text = await lastDownload();
    const result = await openBackup(text, { type: "recovery", value: secret });
    expect(result.records[0].content).toBe("synthetic latest edit");
});

test("manual lock flushes a debounced edit on a responsive server without an extra emergency copy", async () => {
    const store = { ...memoryStore(), remote: true };
    const secret = await setup(store);
    fill("Diary entry", "before debounce");
    click("Lock");
    await screen.findByText("Diary locked", {}, { timeout: 2500 });
    expect(screen.queryByRole("alert")).toBeNull();
    const saved = await openBackup(JSON.stringify(await store.read()), { type: "recovery", value: secret });
    expect(saved.records[0].content).toBe("before debounce");
});

test("a failed rescue keeps drafts hidden and allows a retry before discarding the editor", async () => {
    jest.useFakeTimers();
    const store = { ...memoryStore(), remote: true };
    const secret = await setup(store);
    store.commit.mockImplementation(() => new Promise(() => {}));
    fill("Diary entry", "stalled revision");
    await waitFor(() => expect(store.commit).toHaveBeenCalledTimes(2), { timeout: 3500 });
    fill("Diary entry", "preserve this revision");
    const failure = new Error("temporary local failure");
    jest.spyOn(require("./crypto"), "saveDay").mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    act(() => jest.advanceTimersByTime(IDLE_MS));
    await screen.findByText("Retry encrypted copy");
    expect(screen.queryByLabelText("Diary entry")).toBeNull();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    click("Retry encrypted copy");
    await screen.findByText("Save emergency backup 1");
    click("Save emergency backup 1");
    const saved = await openBackup(await lastDownload(), { type: "recovery", value: secret });
    expect(saved.records[0].content).toBe("preserve this revision");
});

test.each(["debounce", "failed save", "in-flight save"])(
    "external sign-out during %s preserves all pending edits for the returning owner", async (phase) => {
        const owner = { emailVerified: true, email: "test@example.com", uid: "owner" };
        const view = (user) => (
            <AuthContext.Provider value={{ user, auth: {}, isLoading: false }}>
                <Front />
            </AuthContext.Provider>
        );
        const store = { ...memoryStore(), remote: true, canCreate: false };
        const { snapshot, secret } = await createVault(password);
        await store.commit(undefined, snapshot);
        store.commit.mockClear();
        let finish;
        if (phase === "in-flight save") {
            store.commit.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
        } else {
            store.commit.mockRejectedValue(new Error("offline"));
        }
        firestoreStore.mockReturnValue(store);
        jest.useFakeTimers();
        const { rerender } = render(view(owner));
        await screen.findByText("Diary locked");
        fill("Master password", password);
        click("Unlock diary");
        await waitForEntry();
        fill("Diary entry", "first version");
        fireEvent.change(screen.getAllByRole("textbox")[1], { target: { value: "other day" } });
        if (phase === "failed save") {
            expect(await screen.findAllByText("Unsaved", {}, { timeout: 3500 })).toHaveLength(2);
        } else if (phase === "in-flight save") {
            await waitFor(() => expect(store.commit).toHaveBeenCalledTimes(1), { timeout: 3500 });
            fill("Diary entry", "latest version");
            jest.spyOn(require("./crypto"), "saveDay").mockRejectedValueOnce(new Error("temporary failure"));
        }
        rerender(view(null));
        expect(screen.getByRole("alert")).toHaveTextContent("Sign back in");
        expect(screen.queryByLabelText("Diary entry")).toBeNull();
        expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
        if (finish) await act(async () => finish());
        act(() => jest.advanceTimersByTime(1000));
        rerender(view({ ...owner, uid: "someone-else" }));
        await screen.findByText("Diary locked");
        expect(screen.queryByText(/Save emergency backup/)).toBeNull();
        rerender(view(owner));
        await screen.findByText("Save emergency backup 1");
        click("Save emergency backup 1");
        const result = await openBackup(await lastDownload(), { type: "recovery", value: secret });
        expect(result.records.map((entry) => entry.content)).toEqual([
            phase === "in-flight save" ? "latest version" : "first version", "other day",
        ]);
        expect(store.commit).toHaveBeenCalledTimes(phase === "debounce" ? 0 : 1);
        expect(screen.queryByText("Save emergency backup 2")).toBeNull();
    }
);

test("sign-out waits for every rescue download and explicit confirmation, even after unlocking", async () => {
    const store = { ...memoryStore(), remote: true };
    await store.commit(undefined, (await createVault(password)).snapshot);
    store.commit.mockRejectedValue(new Error("offline"));
    const signOut = jest.fn();
    const leaving = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    jest.useFakeTimers();
    render(<Vault store={store} signOut={signOut} />);
    await screen.findByText("Diary locked");
    for (const draft of ["first draft", "second draft"]) {
        fill("Master password", password);
        click("Unlock diary");
        await waitForEntry();
        if (draft === "second draft") {
            click("Diary account");
            click("Sign out");
            expect(signOut).not.toHaveBeenCalled();
        }
        fill("Diary entry", draft);
        await screen.findByText("Unsaved", {}, { timeout: 3500 });
        act(() => jest.advanceTimersByTime(IDLE_MS));
        await screen.findByText("Diary locked");
        click("More options");
        click("Sign out");
        expect(signOut).not.toHaveBeenCalled();
        expect(screen.getByRole("alert")).toHaveFocus();
    }
    expect(leaving()).toBe(true);
    click("Save emergency backup 1");
    expect(screen.getByText("I saved all copies")).toBeDisabled();
    click("Save emergency backup 2");
    click("Sign out");
    expect(signOut).not.toHaveBeenCalled();
    expect(leaving()).toBe(true);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
    click("I saved all copies");
    expect(screen.queryByText(/Save emergency backup/)).toBeNull();
    expect(leaving()).toBe(false);
    click("Sign out");
    expect(signOut).toHaveBeenCalledTimes(1);
});
