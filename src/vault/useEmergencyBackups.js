import { useEffect, useRef, useState } from "react";
import { downloadBackup } from "./forms";

// Keep only ciphertext in this tab. Firebase can sign us out from another tab,
// so production owns this state above the authenticated editor.
export function useEmergencyBackups(uid) {
    const [copies, setCopies] = useState([]);
    const warning = useRef(null);
    const pending = copies.length > 0;
    useEffect(() => {
        if (!pending) return;
        function warn(event) {
            event.preventDefault();
            event.returnValue = "";
        }
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [pending]);

    const own = copies.filter((copy) => copy.uid === uid);
    function keep(snapshot) {
        setCopies((prev) => [...prev, { uid, snapshot, requested: false }]);
    }
    function save(copy) {
        downloadBackup(copy.snapshot);
        setCopies((prev) => prev.map((item) => item === copy ? { ...item, requested: true } : item));
    }
    // A download click alone cannot tell us whether the browser saved the file.
    function confirm() {
        setCopies((prev) => prev.filter((copy) => !own.includes(copy)));
    }
    const notice = own.length > 0 && (
        <aside className="paper gate" role="alert" ref={warning} tabIndex={-1}>
            <p>Some edits were still unconfirmed at lock time. Download each encrypted copy and check that the files are saved before signing out or closing this tab.</p>
            <div className="actions">
                {own.map((copy, index) => (
                    <button key={copy.snapshot.proof.data} onClick={() => save(copy)}>
                        Save emergency backup {index + 1}
                    </button>
                ))}
            </div>
            <p>Confirming removes these copies from this tab.</p>
            <button disabled={!own.every((copy) => copy.requested)} onClick={confirm}>
                I saved all copies
            </button>
        </aside>
    );
    return {
        pending, keep, notice,
        guard: (signOut) => signOut && own.length ? () => warning.current?.focus() : signOut,
    };
}
