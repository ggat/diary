import { initializeApp } from "firebase/app";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import ReactDOM from "react-dom/client";
import "../index.css";
import CurrentDay from "../CurrentDay";
import Vault from "./Vault";
import { firestoreStore } from "./firestoreStore";

// Demo project and local emulator only. This entry point never imports bootstrap.js.
const app = initializeApp({ projectId: "demo-diary" });
const db = getFirestore(app);
const uid = "emulator-owner";
connectFirestoreEmulator(db, "127.0.0.1", 8185, {
    mockUserToken: {
        sub: uid,
        email: "g.gatenashvili@gmail.com",
        email_verified: true,
        firebase: { sign_in_provider: "google.com", identities: {} },
    },
});
const store = firestoreStore(db, uid);
ReactDOM.createRoot(document.getElementById("root")).render(
    <CurrentDay>
        <Vault store={store} author="Test diary"
            notice="Firestore emulator · Synthetic entries only · Data expires when the emulator stops" />
    </CurrentDay>
);
