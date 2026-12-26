import { useState } from "react";

export function download(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function backupName() {
    return "diary-" + new Date().toISOString().replace(/:/g, "-") + ".enc";
}

export function downloadBackup(snapshot) {
    download(backupName(), JSON.stringify(snapshot));
}

export function ActionForm({ children, label, onSubmit, onCancel, failure, disabled = false, className, footer }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function submit(event) {
        event.preventDefault();
        if (busy || disabled) return;
        const values = new FormData(event.currentTarget);
        if (values.has("newPassword")) {
            if (values.get("newPassword").trim().length < 15) {
                setError("Use at least 15 characters for your master password.");
                return;
            }
            if (values.get("newPassword") !== values.get("confirm")) {
                setError("The passwords don’t match.");
                return;
            }
        }
        setBusy(true);
        setError("");
        try {
            await onSubmit(values);
        } catch (error) {
            setError(typeof failure === "function" ? failure(error) : failure);
        } finally {
            setBusy(false);
        }
    }
    return (
        <form className={className} onSubmit={submit}>
            <fieldset disabled={busy}>
                {children}
                {error && <p className="problem" role="alert">{error}</p>}
                <div className="actions">
                    <button type="submit" className="primary" disabled={disabled}>{busy ? "Working…" : label}</button>
                    {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
                </div>
                {footer}
            </fieldset>
        </form>
    );
}

export function NewPassword() {
    return (
        <>
            <label>New master password
                <input name="newPassword" required minLength={15} type="password"
                    autoComplete="new-password" placeholder="At least 15 characters" />
            </label>
            <label>Confirm password
                <input name="confirm" required type="password" autoComplete="new-password" />
            </label>
        </>
    );
}

export function Credential({ recovery }) {
    return (
        <label>{recovery ? "Recovery key" : "Master password"}
            <input key={String(recovery)} type="password" name="credential" required
                autoComplete={recovery ? "off" : "current-password"} spellCheck={false} />
        </label>
    );
}

export function BackupFields() {
    const [recovery, setRecovery] = useState(false);
    return (
        <>
            <label>Encrypted backup
                <input type="file" name="file" required accept=".enc" />
            </label>
            <label>Unlock backup with
                <select name="type" onChange={(e) => setRecovery(e.target.value === "recovery")}>
                    <option value="password">Password at the time of backup</option>
                    <option value="recovery">Recovery key</option>
                </select>
            </label>
            <Credential recovery={recovery} />
        </>
    );
}
