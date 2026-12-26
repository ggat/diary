import ReactDOM from "react-dom/client";
import { getFirestore, setLogLevel } from "firebase/firestore";
import "../index.css";
import "../vault/Vault.css";
import "../backup/Backup.css";
import { ownerSession } from "../ownerSession";
import Migration from "./Migration";
import { migrate } from "./copy";

const root = ReactDOM.createRoot(document.getElementById("root"));
if (window.location.origin === "http://localhost:3103" && window.isSecureContext) {
    setLogLevel("silent");
    const session = ownerSession("diary-migration");
    const db = getFirestore(session.app);
    const run = (...args) => migrate(db, session.current().uid, ...args);
    root.render(<Migration session={session} run={run} />);
} else {
    root.render(<p>Open the migration tool on localhost port 3103.</p>);
}
