import { useState } from "react";
import { ActionForm, Credential, NewPassword, download } from "../vault/forms";
import { createVault } from "../vault/crypto";
import { useIdleLock } from "../vault/useIdleLock";
import { BackupError, createCopy, verifyCopies } from "./workflow";
import "./Backup.css";

function describeFailure(error) {
    return error instanceof BackupError ? error.message :
        "Couldn’t finish. Check the selected files and available browser storage. The original diary is unchanged.";
}

function RecoveryFile() {
    return (
        <label>Recovery key file
            <input name="secret" type="file" required accept=".txt" />
        </label>
    );
}

function SaveKey({ source, setup, onReady }) {
    const [downloaded, setDownloaded] = useState(false);
    return (
        <ActionForm disabled={!downloaded} label="Read diary and create encrypted backup" failure={describeFailure}
            onSubmit={async (form) => {
                const secret = await form.get("secret").text();
                const text = await createCopy(source, setup.snapshot, secret);
                onReady(text);
            }}>
            <h1>Save your recovery key</h1>
            <p>This file can unlock your diary. Store it privately, separate from the backup. You can only download this key during this step.</p>
            <button type="button" onClick={() => {
                download("diary-recovery-key-" + setup.timestamp + ".txt", setup.secret);
                setDownloaded(true);
            }}>Download recovery key</button>
            <p>Choose the saved key file below to confirm it works. The next step reads your full diary and encrypts it in this browser.</p>
            <fieldset disabled={!downloaded}><RecoveryFile /></fieldset>
        </ActionForm>
    );
}

function Verify({ source, archive, timestamp, finish }) {
    const [downloaded, setDownloaded] = useState(!archive);
    return (
        <>
            <h1>{archive ? "Save your backup" : "Verify a backup"}</h1>
            {archive && <>
                <p>Download the encrypted file and keep a second copy on another device or drive.</p>
                <button className="primary" onClick={() => {
                    download("diary-" + timestamp + ".enc", archive);
                    setDownloaded(true);
                }}>Download encrypted backup</button>
            </>}
            {downloaded && <ActionForm label="Restore twice and compare" failure={describeFailure}
                onSubmit={async (form) => {
                    const text = await form.get("backup").text();
                    const secret = await form.get("secret").text();
                    const count = await verifyCopies(source, text, form.get("credential"), secret, archive);
                    finish(count);
                }}>
                <p>Choose the saved backup and key. This browser will test both ways to unlock the file, then reread the diary to compare every entry. Nothing is written to Firebase.</p>
                <label>Encrypted backup file
                    <input name="backup" type="file" required accept=".enc" />
                </label>
                <Credential />
                <RecoveryFile />
                <p className="hint">Files stay in your browser. Verification uses temporary encrypted storage.</p>
            </ActionForm>}
        </>
    );
}

function Steps({ source, end }) {
    useIdleLock(end);
    const [stage, setStage] = useState({ name: "password" });
    async function begin(form) {
        const created = await createVault(form.get("newPassword"));
        const timestamp = new Date().toISOString().replace(/:/g, "-");
        setStage({ name: "key", ...created, timestamp });
    }

    return (
        <>
            <div className="step-line">
                {["password", "key", "verify", "done"].map((name, index) => (
                    <span key={name} aria-current={stage.name === name ? "step" : undefined}>
                        {["Password", "Key", "Backup", "Result"][index]}
                    </span>
                ))}
            </div>
            {stage.name === "password" && <>
                <ActionForm label="Create recovery key" onSubmit={begin} failure={describeFailure}>
                    <h1>Protect your backup</h1>
                    <p>Use a strong, unique passphrase. Keep it in your password manager. If you lose both your password and recovery key, the backup cannot be opened.</p>
                    <NewPassword />
                </ActionForm>
                <button className="link" onClick={() => setStage({ name: "verify" })}>Verify an existing backup</button>
            </>}
            {stage.name === "key" && <SaveKey source={source} setup={stage}
                onReady={(archive) => setStage({ name: "verify", archive, timestamp: stage.timestamp })} />}
            {stage.name === "verify" && <Verify source={source} archive={stage.archive} timestamp={stage.timestamp}
                finish={(count) => setStage({ name: "done", count })} />}
            {stage.name === "done" && <div role="status">
                <h1>Backup verified</h1>
                <p>All {stage.count} entries matched the live diary at the time of verification. Both the master password and recovery key worked independently.</p>
                <p>Keep a second copy of the encrypted file and store the key separately. Any later edits need a fresh backup before migration.</p>
                <p>Your live diary is unchanged and still uses plaintext.</p>
            </div>}
            <footer>
                <button onClick={end}>{stage.name === "done" ? "Finish and sign out" : "Cancel and sign out"}</button>
                <small>Session ends after 15 minutes of inactivity.</small>
            </footer>
        </>
    );
}

export default function Backup({ source }) {
    const [connected, setConnected] = useState(false);
    function end() {
        setConnected(false);
        source.disconnect().finally(() => window.location.reload());
    }
    return (
        <main className="private-diary backup-tool">
            <section className="paper gate">
                <div className="eyebrow">Diary / Read-only backup</div>
                {connected ? <Steps source={source} end={end} /> :
                    <ActionForm label="Sign in with Google" failure="Couldn’t sign in. Use the diary owner’s Google account and allow pop-ups on localhost."
                        onSubmit={async () => {
                            await source.connect();
                            setConnected(true);
                        }}>
                        <h1>Back up your diary</h1>
                        <p>Wait for any edits to save, then close the diary on your other tabs and devices. Leave it closed until verification finishes.</p>
                        <p>This tool reads your existing Firestore diary only when you request a backup or verification. It never displays your entries or changes the originals.</p>
                        <p>Use a trusted browser. Keep your password, recovery key and backup files private.</p>
                    </ActionForm>}
            </section>
        </main>
    );
}
