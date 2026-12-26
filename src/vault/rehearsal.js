import { encryptArchive, openBackup } from "./crypto";

// Pure rehearsal only. The caller supplies a complete, unfiltered collection
// snapshot. Reject unknown fields rather than lose them during conversion.
function sourceRecords(documents) {
    const records = new Map();
    for (const doc of documents) {
        const data = doc.data();
        if (Object.keys(data).sort().join(",") !== "content,day" ||
            !Number.isSafeInteger(data.day) || doc.id !== String(data.day) ||
            typeof data.content !== "string" || records.has(data.day)) {
            throw new Error("Unexpected source record. Stop and review the source schema.");
        }
        records.set(data.day, data.content);
    }
    if (!records.size) throw new Error("Empty source");
    return records;
}

export async function prepareArchive(documents, emptySnapshot, key) {
    const records = Array.from(sourceRecords(documents), ([day, content]) => ({ day, content }));
    return JSON.stringify(await encryptArchive(emptySnapshot, key, records));
}

// Reopen the actual serialized file with no session key. Compare by day, with
// exact string equality including blank days, whitespace and line endings.
export async function verifyArchive(documents, text, credential) {
    const expected = sourceRecords(documents);
    const { records } = await openBackup(text, credential);
    if (expected.size !== records.length ||
        records.some(({ day, content }) => expected.get(day) !== content)) {
        throw new Error("Backup does not match the complete source");
    }
    return records.length;
}
