import "./Front.css";
import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import AuthContext from "./contexts/AuthContext";
import firebase from "firebase/compat/app";
import { auth as firebaseAuth, ui } from "./bootstrap";
import { ownerEmail } from "./firebaseConfig";
import SignInAnimation from "./SignInAnimation";
import DBContext from "./contexts/DBContext";
import Timeline from "./Timeline";
import Card from "./Card";
import usePaginatedCardList from "./hooks/usePaginatedCardList";
import { exportDays } from "./utils/export-days";
import Vault from "./vault/Vault";
import { firestoreStore } from "./vault/firestoreStore";
import { useEmergencyBackups } from "./vault/useEmergencyBackups";

function ExistingDiary({ user, signOut }) {
    const db = useContext(DBContext);
    const [isExporting, setIsExporting] = useState(false);
    const [exportError, setExportError] = useState("");
    const { entries, loadMore, loading, failed } = usePaginatedCardList({ skip: false });

    const handleExport = useCallback(async () => {
        setIsExporting(true);
        setExportError("");

        try {
            await exportDays(db);
        } catch {
            setExportError("Export failed. Please try again.");
        } finally {
            setIsExporting(false);
        }
    }, [db]);

    return (
        <Timeline author={user.email} signOut={signOut} entries={entries}
            ready={entries.length > 0} loading={loading} loadMore={loadMore} notice={failed ? "Loading failed. Try Load More again." : exportError}
            actions={<button className="export-button" disabled={isExporting} onClick={handleExport}>
                {isExporting ? "Exporting..." : "Export"}
            </button>}>
            {(entry) => <Card key={entry.day} entry={entry} />}
        </Timeline>
    );
}

// Ask for per-file access only on a manual backup, without switching the diary account.
async function authorizeDrive(user) {
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.addScope("https://www.googleapis.com/auth/drive.file");
    provider.setCustomParameters({ login_hint: user.email });
    const result = await user.reauthenticateWithPopup(provider);
    if (result.user?.uid !== user.uid || !result.user.emailVerified || result.user.email !== ownerEmail ||
        firebaseAuth.currentUser?.uid !== user.uid || !result.credential?.accessToken) {
        throw new Error("Drive authorization failed");
    }
    return result.credential.accessToken;
}

function EncryptedDiary({ user, signOut, emergency }) {
    const db = useContext(DBContext);
    const store = useMemo(() => firestoreStore(db, user.uid), [db, user.uid]);
    return <Vault store={store} author={user.email} signOut={signOut} emergency={emergency}
        authorizeDrive={() => authorizeDrive(user)} />;
}

export default function Front() {
    const { user, auth, isLoading: isAuthLoading } = useContext(AuthContext);
    const emergency = useEmergencyBackups(user?.uid);
    useEffect(() => {
        if (!isAuthLoading && !user) {
            ui.start("#firebaseui-auth-container", {
                signInFlow: "popup",
                signInOptions: [
                    firebase.auth.GoogleAuthProvider.PROVIDER_ID,
                ],
                callbacks: {
                    signInSuccessWithAuthResult: () => false,
                },
            });
        }
    }, [user, isAuthLoading]);

    if (isAuthLoading) {
        return <div className="auth-loading">Checking Auth...</div>;
    }

    if (!user) {
        return (
            <div className="sign-in-page">
                <div className="cyber-grid"></div>
                <div className="scanlines"></div>
                <div className="cyber-card">
                    <div className="corner corner-tl"></div>
                    <div className="corner corner-tr"></div>
                    <div className="corner corner-bl"></div>
                    <div className="corner corner-br"></div>
                    <SignInAnimation />
                    <h1 className="glitch-title" data-text="Diary">
                        <svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                            <line x1="8" y1="7" x2="16" y2="7" />
                            <line x1="8" y1="11" x2="13" y2="11" />
                        </svg>
                        Diary
                    </h1>
                    <p className="cyber-subtitle">
                        <span className="blink">&gt;</span> authenticate to continue_
                    </p>
                    {emergency.pending && (
                        <p className="emergency-reminder" role="alert">
                            Keep this tab open. Sign back in with the same account to save your emergency backups.
                        </p>
                    )}
                    <div id="firebaseui-auth-container"></div>
                </div>
            </div>
        );
    }

    if (!user.emailVerified || user.email !== ownerEmail) {
        return (
            <div className="auth-error-page">
                <p>Authenticated user has no rights to see the content.</p>
                <button onClick={() => auth.signOut()}>
                    Sign out
                </button>
            </div>
        );
    }

    const legacy = process.env.NODE_ENV === "development" && process.env.REACT_APP_ENCRYPTED_DIARY === "false";
    const Diary = legacy ? ExistingDiary : EncryptedDiary;
    return <Diary key={user.uid} user={user} signOut={() => auth.signOut()} emergency={emergency} />;
}
