import { useEffect, useRef, useState } from "react";
import { changePassword, createVault, openBackup, readDays, unlock } from "./crypto";
import { ActionForm, BackupFields, Credential, NewPassword, download } from "./forms";
import { useEmergencyBackups } from "./useEmergencyBackups";
import { useIdleLock } from "./useIdleLock";
import Journal from "./Journal";
import "./Vault.css";

function Setup({ enter, store }) {
    const [pending, setPending] = useState(null);
    const [restore, setRestore] = useState(false);
    const [downloaded, setDownloaded] = useState(false);

    if (restore) {
        return (
            <ActionForm key="restore" label="Restore diary" onCancel={() => setRestore(false)}
                failure="Restore failed. Check the file, credential and available storage."
                onSubmit={async (form) => {
                    const result = await openBackup(await form.get("file").text(), {
                        type: form.get("type"), value: form.get("credential"),
                    });
                    await store.commit(undefined, result.snapshot);
                    enter(result);
                }}>
                <h1>Restore a backup</h1>
                <p>Every entry must decrypt before anything is saved. Restore only works in an empty diary.</p>
                <BackupFields />
            </ActionForm>
        );
    }

    if (pending) {
        return (
            <ActionForm key="confirm" label="Confirm and open diary"
                onCancel={() => { setPending(null); setDownloaded(false); }}
                failure="Couldn’t confirm setup. Check the saved key and browser storage."
                onSubmit={async (form) => {
                    const key = await unlock(pending.snapshot, {
                        type: "recovery", value: form.get("credential"),
                    });
                    await store.commit(undefined, pending.snapshot);
                    enter({ snapshot: pending.snapshot, key, records: [] });
                }}>
                <h1>Save your recovery key</h1>
                <p>Keep this file somewhere private, separate from backups. It unlocks the entire diary. You can only download it during setup.</p>
                <button type="button" onClick={() => {
                    download("diary-recovery-key.txt", pending.secret);
                    setDownloaded(true);
                }}>Download recovery key</button>
                <p>Open the saved file and paste the key below to confirm.</p>
                <label>Recovery key
                    <input name="credential" type="password" required autoComplete="off"
                        readOnly={!downloaded} placeholder={downloaded ? "" : "Download your key first"} />
                </label>
            </ActionForm>
        );
    }

    return (
        <>
            <ActionForm label="Continue" failure="Setup failed. Check that Web Crypto is available."
                onSubmit={async (form) => setPending(await createVault(form.get("newPassword")))}>
                <h1>Set up your private diary</h1>
                <p>Choose a unique passphrase. If you lose both the password and recovery key, your entries cannot be recovered.</p>
                <NewPassword />
            </ActionForm>
            <button className="link" onClick={() => setRestore(true)}>Restore from backup</button>
        </>
    );
}

function Locked({ enter, store, signOut }) {
    const [mode, setMode] = useState("locked");
    const active = useRef(false);
    useEffect(() => {
        active.current = true;
        return () => { active.current = false; };
    }, []);
    const recover = mode === "recover";
    const expanded = mode === "options";
    const footer = (
        <div className="unlock-options">
            {recover ? (
                <button type="button" onClick={() => setMode("locked")}>Use master password</button>
            ) : (
                <>
                    <button type="button" aria-expanded={expanded}
                        onClick={() => setMode(expanded ? "locked" : "options")}>
                        More options
                    </button>
                    {expanded && (
                        <div className="unlock-links">
                            <button type="button" onClick={() => setMode("recover")}>Use recovery key</button>
                            {signOut && <button type="button" onClick={signOut}>Sign out</button>}
                        </div>
                    )}
                </>
            )}
        </div>
    );
    return (
        <ActionForm key={String(recover)} className="unlock-form" footer={footer}
            label={recover ? "Reset password and unlock" : "Unlock diary"}
            failure="Couldn’t unlock. Check your connection, credential and diary data."
            onSubmit={async (form) => {
                const credential = {
                    type: recover ? "recovery" : "password", value: form.get("credential"),
                };
                const snapshot = await store.read();
                // A slow server read can outlive the form that requested recovery.
                if (!active.current) return;
                const key = await unlock(snapshot, credential);
                const records = await readDays(snapshot, key);
                let current = snapshot;
                if (recover) {
                    current = await changePassword(snapshot, credential, form.get("newPassword"));
                    if (!active.current) return;
                    await store.commit(snapshot, current);
                }
                enter({ snapshot: current, key, records });
            }}>
            <h1>{recover ? "Recover your diary" : "Diary locked"}</h1>
            <Credential recovery={recover} />
            {recover && <NewPassword />}
        </ActionForm>
    );
}

function Credentials({ exists, reset, store, enter, signOut }) {
    useIdleLock(reset);
    return (
        <section className="paper gate">
            {exists ? <Locked enter={enter} store={store} signOut={signOut} />
                : <Setup enter={enter} store={store} />}
        </section>
    );
}

function Session({ store, lock, author, signOut, authorizeDrive, exists, reset }) {
    const [session, enter] = useState(null);
    if (session) return <Journal author={author} signOut={signOut} initial={session} lock={lock}
        store={store} authorizeDrive={authorizeDrive} />;
    return <Credentials exists={exists} reset={reset} store={store} enter={enter} signOut={signOut} />;
}

function Gate({ store, signOut, ...props }) {
    const [state, setState] = useState("checking");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let active = true;
        store.exists().then(
            (exists) => { if (active) setState(exists ? "locked" : "missing"); },
            () => { if (active) setState("failed"); }
        );
        return () => { active = false; };
    }, [store]);

    // Expire credentials and any in-flight unlock without repeating the storage check.
    if (state === "locked" || (state === "missing" && store.canCreate !== false)) {
        return <Session key={attempt} reset={() => setAttempt((n) => n + 1)}
            exists={state === "locked"} store={store} signOut={signOut} {...props} />;
    }
    return (
        <section className="paper gate">
            {state === "checking" ? <p>Checking storage…</p>
                : state === "failed" ? <p role="alert">Can’t read this diary. Check access and connectivity, then reload.</p>
                : <p role="alert">This account has no verified encrypted diary yet. Setup is paused until migration is verified.</p>}
            {signOut && state !== "checking" &&
                <button className="link" onClick={signOut}>Sign out</button>}
        </section>
    );
}

export default function Vault({ store, author, signOut, notice, authorizeDrive, emergency }) {
    const [generation, setGeneration] = useState(0);
    const local = useEmergencyBackups();
    const backups = emergency || local;
    function lock(fallback) {
        if (fallback) backups.keep(fallback);
        setGeneration((prev) => prev + 1);
    }
    return (
        <main className="private-diary">
            {notice && <aside className="preview-note">{notice}</aside>}
            {backups.notice}
            <Gate key={generation} store={store} lock={lock} author={author} signOut={backups.guard(signOut)}
                authorizeDrive={authorizeDrive} />
        </main>
    );
}
