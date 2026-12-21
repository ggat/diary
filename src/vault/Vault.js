import { useEffect, useState } from "react";
import { changePassword, createVault, openBackup, readDays, unlock } from "./crypto";
import { ActionForm, BackupFields, Credential, NewPassword, download, downloadBackup } from "./forms";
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

function Locked({ snapshot, enter, store, signOut }) {
    const [mode, setMode] = useState("locked");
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
            failure="Couldn’t unlock. Check your credential and diary data."
            onSubmit={async (form) => {
                const credential = {
                    type: recover ? "recovery" : "password", value: form.get("credential"),
                };
                const key = await unlock(snapshot, credential);
                const records = await readDays(snapshot, key);
                let current = snapshot;
                if (recover) {
                    current = await changePassword(snapshot, credential, form.get("newPassword"));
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

function Gate({ store, lock, enter, signOut }) {
    useIdleLock(() => lock());
    const [snapshot, setSnapshot] = useState(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let active = true;
        store.read().then(
            (data) => { if (active) setSnapshot(data); },
            () => { if (active) setFailed(true); }
        );
        return () => { active = false; };
    }, [store]);

    return (
        <section className="paper gate">
            {failed ? <p role="alert">Can’t read this diary. Check access and connectivity, then reload.</p>
                : snapshot === null ? <p>Checking storage…</p>
                : snapshot === undefined && store.canCreate === false
                    ? <p role="alert">This account has no verified encrypted diary yet. Setup is paused until migration is verified.</p>
                : snapshot === undefined ? <Setup enter={enter} store={store} />
                : <Locked snapshot={snapshot} enter={enter} store={store} signOut={signOut} />}
            {signOut && (failed || snapshot === undefined) &&
                <button className="link" onClick={signOut}>Sign out</button>}
        </section>
    );
}

function Session({ store, lock, author, signOut, authorizeDrive }) {
    const [session, enter] = useState(null);
    if (session) return <Journal author={author} signOut={signOut} initial={session} lock={lock}
        store={store} authorizeDrive={authorizeDrive} />;
    return <Gate signOut={signOut} store={store} lock={lock} enter={enter} />;
}

export default function Vault({ store, author, signOut, notice, authorizeDrive }) {
    const [generation, setGeneration] = useState(0);
    const [emergency, setEmergency] = useState([]);
    function lock(fallback) {
        if (fallback) setEmergency((prev) => [...prev, fallback]);
        setGeneration((prev) => prev + 1);
    }
    useEffect(() => {
        if (!emergency.length) return;
        function warn(event) {
            event.preventDefault();
            event.returnValue = "";
        }
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [emergency]);
    return (
        <main className="private-diary">
            {notice && <aside className="preview-note">{notice}</aside>}
            {emergency.length > 0 && (
                <aside className="paper gate" role="alert">
                    <p>Some edits were still unconfirmed at lock time. Download each encrypted copy before leaving this tab.</p>
                    {emergency.map((snapshot, index) => (
                        <button key={snapshot.proof.data} onClick={() => downloadBackup(snapshot)}>
                            Save emergency backup {index + 1}
                        </button>
                    ))}
                </aside>
            )}
            <Session key={generation} store={store} lock={lock} author={author} signOut={signOut}
                authorizeDrive={authorizeDrive} />
        </main>
    );
}
