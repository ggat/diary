import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { downloadBackup } from "./forms";

// Keep only ciphertext in this tab. Firebase can sign us out from another tab,
// so production owns this state above the authenticated editor.
export function useEmergencyBackups(uid) {
    const [copies, setCopies] = useState([]);
    const sequence = useRef(0);
    const warning = useRef(null);
    const pending = copies.length > 0;
    useLayoutEffect(() => {
        if (!pending) return;
        function warn(event) {
            event.preventDefault();
            event.returnValue = "";
        }
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [pending]);

    const own = copies.filter((copy) => copy.uid === uid);
    // Register the warning immediately, even if encryption is still finishing
    // after a sign-out. Bind the result to the owner who made the edit.
    const keep = useCallback((result) => {
        const id = ++sequence.current;
        const ready = !result.then;
        setCopies((prev) => [...prev, { id, uid, snapshot: ready ? result : null, requested: false }]);
        if (ready) return;
        function finish(update) {
            setCopies((prev) => prev.map((item) => item.id === id ? { ...item, ...update } : item));
        }
        result.then((snapshot) => finish({ snapshot }), () => finish({ failed: true }));
    }, [uid]);
    function save(copy) {
        downloadBackup(copy.snapshot);
        setCopies((prev) => prev.map((item) => item === copy ? { ...item, requested: true } : item));
    }
    // A download click alone cannot tell us whether the browser saved the file.
    function confirm() {
        setCopies((prev) => prev.filter((copy) => !own.includes(copy)));
    }
    const available = own.filter((copy) => !copy.failed);
    const notice = own.length > 0 && (
        <aside className="paper gate" role="alert" ref={warning} tabIndex={-1}>
            <p>Some edits may be missing from the saved diary. Download each encrypted copy and check that the files are saved before signing out or closing this tab.</p>
            <div className="actions">
                {available.map((copy, index) => copy.snapshot ? (
                    <button key={copy.id} onClick={() => save(copy)}>
                        Save emergency backup {index + 1}
                    </button>
                ) : <p key={copy.id}>Preparing encrypted copy…</p>)}
            </div>
            {own.filter((copy) => copy.failed).map((copy) => (
                <div key={copy.id}>
                    <p>Encryption failed during sign-out. No copy of that draft is available. Check your saved entries when you return.</p>
                    <button onClick={() => setCopies((prev) => prev.filter((item) => item !== copy))}>
                        Acknowledge missing copy
                    </button>
                </div>
            ))}
            {available.length > 0 && <>
                <p>Confirming removes these copies from this tab.</p>
                <button disabled={!own.every((copy) => copy.requested)} onClick={confirm}>
                    I saved all copies
                </button>
            </>}
        </aside>
    );
    return {
        pending, keep, notice,
        guard: (signOut) => signOut && own.length ? () => warning.current?.focus() : signOut,
    };
}
