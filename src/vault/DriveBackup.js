import { useEffect, useRef, useState } from "react";
import { readDays } from "./crypto";
import { uploadBackup } from "./drive";
import { backupName } from "./forms";
import MonthlyBackup from "./schedule/MonthlyBackup";

export default function DriveBackup({ authorize, store, snapshot, diaryKey, onBusy }) {
    const active = useRef(null);
    const [status, setStatus] = useState({});
    useEffect(() => () => active.current?.abort(), []);

    async function backUp() {
        if (active.current) return;
        const controller = new AbortController();
        const { signal } = controller;
        active.current = controller;
        onBusy(true);
        setStatus({ progress: "Waiting for Google…" });
        let failure = "Couldn’t connect to Drive. Allow pop-ups and use the diary owner’s Google account.";
        try {
            // Open the popup directly from the click, before any asynchronous reads.
            const token = await authorize();
            if (signal.aborted) return;
            setStatus({ progress: "Checking the saved diary…" });
            failure = "Couldn’t verify the saved diary. Check your connection and reload before trying again.";
            const saved = await store.read();
            if (signal.aborted) return;
            if (saved?.id !== snapshot.id || saved.proof.iv !== snapshot.proof.iv ||
                saved.proof.data !== snapshot.proof.data) {
                setStatus({ error: "The saved diary has changed. Reload before backing up." });
                return;
            }
            await readDays(saved, diaryKey);
            if (signal.aborted) return;
            setStatus({ progress: "Uploading and verifying…" });
            failure = "Couldn’t confirm the Drive backup. A file may exist. Try again or download an encrypted copy.";
            const url = await uploadBackup({ token, name: backupName(), snapshot: saved, signal });
            if (!signal.aborted) setStatus({ url });
        } catch {
            if (!signal.aborted) setStatus({ error: failure });
        } finally {
            if (!signal.aborted) {
                active.current = null;
                onBusy(false);
            }
        }
    }

    function cancel() {
        active.current.abort();
        active.current = null;
        onBusy(false);
        setStatus({ error: "Backup stopped. Any file already uploaded will remain in Drive." });
    }

    return (
        <section className="drive-backup" aria-label="Google Drive">
            <h2>Google Drive</h2>
            <p>Save an extra encrypted file in My Drive. Manual copies stay separate from the monthly schedule.</p>
            <div className="actions">
                <button className="primary" onClick={backUp} disabled={!!status.progress}>Back up now</button>
                {status.progress && <button onClick={cancel}>Cancel</button>}
            </div>
            {status.progress && <p role="status">{status.progress}</p>}
            {status.error && <p className="problem" role="alert">{status.error}</p>}
            {status.url && <p role="status">Backup verified.{" "}
                <a href={status.url} target="_blank" rel="noreferrer">View in Drive</a>
            </p>}
            {store.schedule && <MonthlyBackup schedule={store.schedule} snapshot={snapshot} />}
        </section>
    );
}
