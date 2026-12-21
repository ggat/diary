import { collection, getDocs, getFirestore } from "firebase/firestore/lite";
import { ownerSession } from "../ownerSession";

// In-memory authentication and no offline cache. This module has no write API.
export function ownerSource() {
    const session = ownerSession("read-only-backup");
    const db = getFirestore(session.app);
    return {
        connect: session.connect,
        disconnect: session.disconnect,
        async read() {
            const user = session.current();
            const result = await getDocs(collection(db, "days"));
            if (session.current() !== user) throw new Error("Session changed");
            return result.docs;
        },
    };
}
