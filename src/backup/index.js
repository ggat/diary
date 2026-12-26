import ReactDOM from "react-dom/client";
import "../index.css";
import "../vault/Vault.css";
import { ownerSource } from "./source";
import Backup from "./Backup";

const root = ReactDOM.createRoot(document.getElementById("root"));
if (window.location.origin === "http://localhost:3102" && window.isSecureContext) {
    root.render(<Backup source={ownerSource()} />);
} else {
    root.render(<p>Open the private backup tool on localhost port 3102.</p>);
}
