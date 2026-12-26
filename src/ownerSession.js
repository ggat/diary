import { initializeApp } from "firebase/app";
import {
    browserPopupRedirectResolver, GoogleAuthProvider, initializeAuth,
    inMemoryPersistence, signInWithPopup, signOut,
} from "firebase/auth";
import { firebaseConfig, ownerEmail } from "./firebaseConfig";

export function ownerSession(name) {
    const app = initializeApp(firebaseConfig, name);
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    function owner(user) {
        return user?.emailVerified && user.email === ownerEmail;
    }

    return {
        app,
        async connect() {
            const { user } = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
            if (!owner(user)) {
                await signOut(auth);
                throw new Error("Owner required");
            }
        },
        current() {
            if (!owner(auth.currentUser)) throw new Error("Owner required");
            return auth.currentUser;
        },
        disconnect: () => signOut(auth),
    };
}
