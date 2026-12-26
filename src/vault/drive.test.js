import { createHash, webcrypto } from "crypto";
import { TextEncoder } from "util";
import { uploadBackup } from "./drive";

Object.assign(window, { TextEncoder });
Object.defineProperty(window, "crypto", { value: webcrypto });
const original = window.fetch;
const input = {
    name: "diary-test.enc", snapshot: { data: "synthetic encrypted payload" },
    token: "test-token", signal: new AbortController().signal,
};
const location = "https://www.googleapis.com/upload/drive/v3/files?upload_id=test";
const contents = JSON.stringify(input.snapshot);
const metadata = {
    id: "new_file-1", size: String(contents.length),
    sha256Checksum: createHash("sha256").update(contents).digest("hex"),
};

beforeEach(() => {
    window.fetch = jest.fn();
});
afterEach(() => {
    window.fetch = original;
});

function simulateUpload(file) {
    window.fetch.mockResolvedValueOnce({ ok: true, headers: { get: () => location } })
        .mockResolvedValueOnce({ ok: true, json: async () => file });
}

test("creates a new Drive file on every request and verifies its checksum and size", async () => {
    for (const id of ["new_file-1", "new_file-2"]) {
        simulateUpload({ ...metadata, id });
        await expect(uploadBackup(input)).resolves.toBe("https://drive.google.com/file/d/" + id + "/view");
    }
    const calls = window.fetch.mock.calls;
    expect(calls.map(([, request]) => request.method)).toEqual(["POST", "PUT", "POST", "PUT"]);
    expect(JSON.parse(calls[0][1].body)).toEqual({ name: input.name, mimeType: "application/octet-stream" });
    expect(calls[1][0]).toBe(location);
    expect(calls[1][1].body).toEqual(new TextEncoder().encode(contents));
    for (const [, request] of calls) {
        expect(request.headers.Authorization).toBe("Bearer test-token");
        expect(request.redirect).toBe("error");
        expect(request.signal).toBe(input.signal);
    }
});

test.each([{ size: "0" }, { sha256Checksum: "wrong" }, { id: "../other-file" }])(
    "does not confirm a bad upload response %j", async (overrides) => {
        simulateUpload({ ...metadata, ...overrides });
        await expect(uploadBackup(input)).rejects.toThrow();
        expect(window.fetch).toHaveBeenCalledTimes(2);
    }
);

test("rejects an incomplete copy when Drive omits the checksum", async () => {
    simulateUpload({ id: metadata.id });
    window.fetch.mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
    await expect(uploadBackup(input)).rejects.toThrow(/mismatch/);
});

test("refuses failed requests or unexpected upload destinations before sending bytes", async () => {
    window.fetch.mockResolvedValueOnce({ ok: false, status: 403 })
        .mockResolvedValueOnce({ ok: true, headers: { get: () => location.replace("www.googleapis.com", "example.org") } });
    await expect(uploadBackup(input)).rejects.toThrow(/request failed/);
    await expect(uploadBackup(input)).rejects.toThrow(/destination/);
    expect(window.fetch).toHaveBeenCalledTimes(2);
});
