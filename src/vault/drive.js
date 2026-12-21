const uploadPath = "/upload/drive/v3/files";
const origin = "https://www.googleapis.com";
const mimeType = "application/octet-stream";

// Each upload creates a new file in My Drive. Never search for or replace old copies.
export async function uploadBackup({ token, name, snapshot, signal }) {
    const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
    const request = async (url, options = {}) => {
        const response = await fetch(url, {
            ...options, signal, redirect: "error", credentials: "omit", cache: "no-store",
            headers: { Authorization: "Bearer " + token, ...options.headers },
        });
        if (!response.ok) throw new Error("Drive request failed");
        return response;
    };

    // Use a resumable session so the same flow works for files larger than 5 MB.
    const start = await request(origin + uploadPath + "?uploadType=resumable&fields=id,size,sha256Checksum", {
        method: "POST",
        headers: {
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": mimeType,
            "X-Upload-Content-Length": String(bytes.length),
        },
        body: JSON.stringify({ name, mimeType }),
    });
    const location = new URL(start.headers.get("Location"));
    if (location.origin !== origin || location.pathname !== uploadPath || !location.searchParams.has("upload_id")) {
        throw new Error("Unexpected upload destination");
    }
    const response = await request(location.href, {
        method: "PUT", headers: { "Content-Type": mimeType }, body: bytes,
    });
    const file = await response.json();
    if (typeof file.id !== "string" || !/^[\w-]+$/.test(file.id)) throw new Error("Missing file ID");

    if (file.sha256Checksum) {
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
        if (file.sha256Checksum !== hex || Number(file.size) !== bytes.length) {
            throw new Error("Backup checksum mismatch");
        }
    } else {
        // Drive doesn't always return a checksum. Read back only the file we just created.
        const saved = await request(origin + "/drive/v3/files/" + file.id + "?alt=media");
        const copy = new Uint8Array(await saved.arrayBuffer());
        if (copy.length !== bytes.length || !copy.every((byte, i) => byte === bytes[i])) {
            throw new Error("Backup readback mismatch");
        }
    }
    return "https://drive.google.com/file/d/" + file.id + "/view";
}
