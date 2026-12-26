import { useCallback, useLayoutEffect, useRef, useState } from "react";
import Timeline from "../Timeline";
import EntryCard from "../EntryCard";
import { changePassword, openBackup, saveDay, unlock } from "./crypto";
import { ActionForm, BackupFields, Credential, NewPassword, downloadBackup } from "./forms";
import { useIdleLock } from "./useIdleLock";
import DriveBackup from "./DriveBackup";

function Settings({ snapshot, replace, close, store, authorizeDrive, diaryKey }) {
    const [action, setAction] = useState("");
    const [message, setMessage] = useState("");
    const [backingUp, setBackingUp] = useState(false);
    function finish(text) {
        setAction("");
        setMessage(text);
    }
    const cancel = () => finish("");

    if (action === "verify") {
        return (
            <ActionForm label="Verify" onCancel={cancel} failure="That key did not unlock this diary."
                onSubmit={async (form) => {
                    await unlock(snapshot, { type: "recovery", value: form.get("credential") });
                    finish("Recovery key verified.");
                }}>
                <h1>Verify recovery key</h1>
                <Credential recovery />
            </ActionForm>
        );
    }
    if (action === "change") {
        return (
            <ActionForm label="Save new password" onCancel={cancel}
                failure="Password change failed. Check the current password or reload the diary."
                onSubmit={async (form) => {
                    const next = await changePassword(snapshot, {
                        type: "password", value: form.get("credential"),
                    }, form.get("newPassword"));
                    await replace(next);
                    finish("Password changed. Download a new backup.");
                }}>
                <h1>Change password</h1>
                <p>Existing backup files still use the password you had when you created them.</p>
                <Credential />
                <NewPassword />
            </ActionForm>
        );
    }
    if (action === "check") {
        return (
            <ActionForm label="Check backup" onCancel={cancel}
                failure="Couldn’t verify this backup. Check the file and credential."
                onSubmit={async (form) => {
                    const result = await openBackup(await form.get("file").text(), {
                        type: form.get("type"), value: form.get("credential"),
                    });
                    const same = result.snapshot.id === snapshot.id &&
                        result.snapshot.proof.data === snapshot.proof.data;
                    finish(same ? `Verified all ${result.records.length} entries against this diary.`
                        : "The file opens, but it doesn’t match this diary’s current backup.");
                }}>
                <h1>Verify backup</h1>
                <p>Open every entry and compare the backup with this diary. No data will change.</p>
                <BackupFields />
            </ActionForm>
        );
    }
    return (
        <>
            <h1>Privacy &amp; backups</h1>
            <p>Encrypted on this device · Locks after 15 minutes of inactivity</p>
            {authorizeDrive && <DriveBackup authorize={authorizeDrive} store={store} snapshot={snapshot}
                diaryKey={diaryKey} onBusy={setBackingUp} />}
            <div className="options">
                <button onClick={() => downloadBackup(snapshot)}>Download encrypted backup</button>
                <button disabled={backingUp} onClick={() => setAction("check")}>Verify backup</button>
                <button disabled={backingUp} onClick={() => setAction("change")}>Change password</button>
                <button disabled={backingUp} onClick={() => setAction("verify")}>Verify recovery key</button>
            </div>
            {message && <p role="status">{message}</p>}
            <p>{store.remote ? "Entries are encrypted before syncing to Firestore. Keep an independent backup."
                : "Restore in an empty browser profile to keep your current entries intact. Clearing site data removes the local diary."}</p>
            <button disabled={backingUp} onClick={close}>Back to diary</button>
        </>
    );
}

export default function Journal({ initial, store, lock, keep, author, signOut, authorizeDrive }) {
    const [settingsSnapshot, setSettingsSnapshot] = useState(null);
    const [limit, setLimit] = useState(10);
    const [records, setRecords] = useState(() =>
        new Map(initial.records.map((r) => [r.day, r.content])));
    const [status, setStatus] = useState("Saved");
    const [lastEdit, setLastEdit] = useState(null);
    const snapshot = useRef(initial.snapshot);
    const pending = useRef(new Map());
    const writing = useRef(null);
    const timer = useRef(null);
    const emergency = useRef(null);
    const active = useRef(true);
    const [locking, setLocking] = useState("");

    async function replace(next) {
        if (!active.current) throw new Error("Diary session closed");
        await store.commit(snapshot.current, next);
        snapshot.current = next;
    }

    const encryptedCopy = useCallback(async (edits) => {
        let next = snapshot.current;
        for (const [day, content] of edits) {
            next = await saveDay(next, initial.key, day, content);
        }
        return next;
    }, [initial.key]);

    // A transient browser failure must not discard the draft. An external
    // sign-out may already have removed the editor, so retry once locally.
    const rescueCopy = useCallback((drafts) => {
        const edits = new Map(drafts);
        return encryptedCopy(edits).catch(() => encryptedCopy(edits));
    }, [encryptedCopy]);

    function isCurrent(edits) {
        return edits.size === pending.current.size &&
            [...edits].every(([day, value]) => pending.current.get(day) === value);
    }

    // Keep independent edits per card. Only clear a draft after that exact
    // revision is acknowledged, including when edits arrive during a write.
    async function flush() {
        setStatus("Saving…");
        while (active.current && pending.current.size) {
            const edits = new Map(pending.current);
            try {
                const next = await encryptedCopy(edits);
                if (!active.current) return;
                if (isCurrent(edits)) emergency.current = next;
                await replace(next);
                if (!active.current) return;
                emergency.current = null;
                for (const [day, content] of edits) {
                    if (pending.current.get(day) === content) pending.current.delete(day);
                }
            } catch {
                if (!active.current) return;
                if (!isCurrent(edits)) continue;
                setStatus("Unsaved");
                return;
            }
        }
        setStatus("Saved");
    }

    function save() {
        clearTimeout(timer.current);
        if (!writing.current) {
            writing.current = flush().finally(() => { writing.current = null; });
        }
        return writing.current;
    }

    function edit(day, content) {
        setRecords((prev) => new Map(prev).set(day, content));
        setLastEdit(day);
        setStatus("Saving…");
        emergency.current = null;
        pending.current.set(day, content);
        clearTimeout(timer.current);
        if (store.remote) timer.current = setTimeout(save, 750);
        else save();
    }

    async function finishLock() {
        setLocking("working");
        if (pending.current.size && !emergency.current) {
            try {
                emergency.current = await rescueCopy(pending.current);
            } catch {
                // Keep the editor hidden and the unload guard active until
                // we have a safe copy or the server has acknowledged the save.
                if (active.current && pending.current.size) {
                    setLocking("retry");
                    return;
                }
            }
        }
        if (active.current) lock();
    }

    async function lockNow(manual) {
        if (locking) return;
        setLocking("working");
        clearTimeout(timer.current);
        if (pending.current.size && !store.remote) await save();
        if (manual && store.remote && pending.current.size && status !== "Unsaved") {
            // Hide the editor immediately. Give a debounced save a short chance
            // to finish, but never wait indefinitely for a stalled server.
            let timeout;
            await Promise.race([save(), new Promise((resolve) => { timeout = setTimeout(resolve, 1000); })]);
            clearTimeout(timeout);
        }
        if (active.current) await finishLock();
    }
    useIdleLock(() => lockNow(false));

    useLayoutEffect(() => {
        active.current = true;
        const drafts = pending.current;
        function warn(event) {
            if (drafts.size) {
                event.preventDefault();
                event.returnValue = "";
            }
        }
        window.addEventListener("beforeunload", warn);
        return () => {
            active.current = false;
            window.removeEventListener("beforeunload", warn);
            clearTimeout(timer.current);
            // One handoff for manual lock, idle lock and external auth loss.
            // The last prepared copy is invalidated on every newer edit.
            if (drafts.size) keep(emergency.current || rescueCopy(drafts));
        };
    }, [rescueCopy, keep]);

    if (locking === "retry") return (
        <section className="paper gate" role="alert">
            <p>Couldn’t encrypt the latest edits. Keep this tab open and retry before leaving.</p>
            <button onClick={finishLock}>Retry encrypted copy</button>
        </section>
    );
    if (locking) return <div className="paper gate">Locking…</div>;
    if (settingsSnapshot) {
        return (
            <section className="paper gate">
                <Settings snapshot={settingsSnapshot} store={store}
                    replace={async (next) => {
                        await replace(next);
                        setSettingsSnapshot(next);
                    }}
                    authorizeDrive={authorizeDrive} diaryKey={initial.key}
                    close={() => setSettingsSnapshot(null)} />
            </section>
        );
    }

    const busy = status !== "Saved";
    const entries = Array.from(records, ([day, content]) => ({ day, content }))
        .sort((a, b) => b.day - a.day);
    const actions = (
        <>
            <button type="button" className="privacy-button" disabled={busy}
                onClick={() => setSettingsSnapshot(snapshot.current)}
                aria-label="Privacy & backups" title="Privacy & backups">
                <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2.5 20 6v5c0 5-3.5 8.3-8 10.5C7.5 19.3 4 16 4 11V6z" />
                    <path d="m8.5 11.5 2.4 2.4 4.6-4.8" />
                </svg>
                <span>Privacy<span> &amp; backups</span></span>
            </button>
            <button type="button" className="lock-button" disabled={busy && !store.remote}
                onClick={() => lockNow(true)}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <rect x="4" y="10" width="16" height="12" rx="3" />
                    <path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2" />
                </svg>
                Lock
            </button>
        </>
    );
    const notice = status === "Unsaved" && (
        <div role="alert">
            <p>Couldn’t save. Check for a newer edit or a connection issue. Keep this tab open until your edit is backed up.</p>
            <button onClick={save}>Retry save</button>
            {emergency.current && <button onClick={() => downloadBackup(emergency.current)}>Download unsaved copy</button>}
        </div>
    );
    return (
        <Timeline author={author || "Diary"} signOut={signOut} busy={busy}
            entries={entries.slice(0, limit)} actions={actions} notice={notice}
            loadMore={limit < entries.length ? () => setLimit((n) => n + 5) : null}>
            {(entry, today) => (
                <EntryCard key={entry.day} entry={entry} today={today} controlled
                    onChange={(event) => edit(entry.day, event.target.value)}
                    status={{
                        text: entry.day === (lastEdit ?? today) || pending.current.has(entry.day) ? status : "",
                        color: busy ? "#a43025" : "green",
                    }} />
            )}
        </Timeline>
    );
}
