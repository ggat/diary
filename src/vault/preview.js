import ReactDOM from "react-dom/client";
import "../index.css";
import CurrentDay from "../CurrentDay";
import Vault from "./Vault";
import { localStore } from "./store";

const store = localStore();
ReactDOM.createRoot(document.getElementById("root")).render(
    <CurrentDay>
        <Vault store={store} notice="Local preview · Test entries only · No Firebase sync" />
    </CurrentDay>
);
