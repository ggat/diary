import { useContext, useMemo, useRef, useState } from "react";
import { doc, setDoc } from "firebase/firestore";
import { debounce } from "./utils/debounce";
import DBContext from "./contexts/DBContext";
import CurrentDayContext from "./contexts/CurrentDayContext";
import EntryCard from "./EntryCard";

// Legacy writer only. The encrypted editor passes its own handler to EntryCard.
export default function Card({ entry }) {
    const db = useContext(DBContext);
    const today = useContext(CurrentDayContext);
    const revision = useRef(0);
    const [status, setStatus] = useState({ text: " " });
    const save = useMemo(() => debounce(async (content, edit) => {
        try {
            await setDoc(doc(db, "days", String(entry.day)), { day: entry.day, content });
            if (edit === revision.current) setStatus({ text: "Saved", color: "green" });
        } catch {
            if (edit === revision.current) setStatus({ text: "Save failed. Keep this tab open.", color: "red" });
        }
    }, 4000), [db, entry.day]);

    function handleChange(event) {
        setStatus({ text: "Unsaved...", color: "red" });
        save(event.target.value, ++revision.current);
    }

    return <EntryCard entry={entry} today={today} status={status} onChange={handleChange} />;
}
