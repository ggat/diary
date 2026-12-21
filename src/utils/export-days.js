import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { dayToDateTimeObj, toDateString } from "./day-to-date-time-obj";

function toExportRecord({ day, content }) {
    return {
        day,
        date: toDateString(dayToDateTimeObj(day)),
        content: content || "",
    };
}

function buildBackupPayload(records) {
    return {
        exportedAt: new Date().toISOString(),
        version: 1,
        records,
    };
}

function downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

function backupFilename() {
    const date = new Date().toISOString().slice(0, 10);
    return `diary-backup-${date}.json`;
}

export async function exportDays(db) {
    const daysQuery = query(
        collection(db, "days"),
        orderBy("day", "asc")
    );
    const snapshot = await getDocs(daysQuery);
    const records = [];

    snapshot.forEach((doc) => {
        records.push(toExportRecord(doc.data()));
    });

    downloadJson(backupFilename(), buildBackupPayload(records));
}
