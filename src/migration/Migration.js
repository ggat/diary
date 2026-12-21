import { useEffect, useState } from "react";
import { ActionForm, Credential } from "../vault/forms";
import { useIdleLock } from "../vault/useIdleLock";
import { BackupError } from "../backup/workflow";

function describeFailure(error) {
    return error instanceof BackupError ? error.message :
        "Verification did not finish. Your originals are retained. Editing may be paused. Keep the diary closed and retry with the same files. If it fails again, stop here.";
}

function OwnerStep({ run, end }) {
    const [progress, setProgress] = useState("");
    const [count, setCount] = useState(null);
    useIdleLock(end);
    useEffect(() => {
        if (!progress) return;
        function warn(event) {
            event.preventDefault();
            event.returnValue = "";
        }
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [progress]);

    if (count !== null) {
        return (
            <>
                <div role="status">
                    <h1>Migration verified</h1>
                    <p>All {count} entries matched the originals after the encrypted copy was read back from Firestore. Both unlock methods worked.</p>
                    <p>The originals remain intact and read-only. Leave the old diary closed until the encrypted app is live.</p>
                    <p>You can now report “Migration verified” without sharing files, credentials or screenshots.</p>
                </div>
                <button className="primary" onClick={end}>Finish and sign out</button>
            </>
        );
    }

    async function submit(form) {
        setProgress("Opening your selected files…");
        try {
            const text = await form.get("backup").text();
            const secret = await form.get("secret").text();
            setCount(await run(text, form.get("credential"), secret, setProgress));
        } finally {
            setProgress("");
        }
    }
    return (
        <ActionForm label="Verify and copy to Firebase" onSubmit={submit} onCancel={end} failure={describeFailure}>
            <h1>Copy your encrypted diary</h1>
            <p>Use the same backup, password and recovery key you verified. Your browser checks the current diary before pausing edits. It then checks again, copies encrypted entries and verifies them in Firestore.</p>
            <label>Encrypted backup
                <input name="backup" type="file" required accept=".enc" />
            </label>
            <Credential />
            <label>Recovery key file
                <input name="secret" type="file" required accept=".txt" />
            </label>
            <p className="hint">Your password and recovery secret stay in this browser. Only encrypted content, dates, wrapped keys and migration metadata are written to Firestore.</p>
            <label><input type="checkbox" required style={{ width: "auto" }} /> My edits are saved, the diary is closed on all devices and I have a separate copy of my backup.</label>
            {progress && <p role="status">{progress} Keep this tab open.</p>}
        </ActionForm>
    );
}

export default function Migration({ session, run }) {
    const [connected, setConnected] = useState(false);
    function end() {
        setConnected(false);
        session.disconnect().finally(() => window.location.reload());
    }
    return (
        <main className="private-diary backup-tool">
            <section className="paper gate">
                <div className="eyebrow">Diary / Production migration</div>
                {connected ? <OwnerStep run={run} end={end} /> :
                    <ActionForm label="Sign in with Google"
                        failure="Sign-in failed. Use the diary owner’s Google account and allow pop-ups for localhost."
                        onSubmit={async () => {
                            await session.connect();
                            setConnected(true);
                        }}>
                        <h1>Move to encrypted storage</h1>
                        <p>This tool adds an encrypted copy to your live Firebase project. It never deletes or replaces your original entries.</p>
                        <p>Wait for all edits to save and close the old diary on every device. Keep a second copy of your encrypted backup and store your recovery key separately.</p>
                        <p>Signing in alone won’t change anything. After the backup passes its first check, the migration pauses editing until the new app is ready.</p>
                    </ActionForm>}
            </section>
        </main>
    );
}
