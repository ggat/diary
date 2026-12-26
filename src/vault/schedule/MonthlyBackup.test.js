import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import MonthlyBackup from "./MonthlyBackup";

const snapshot = {
    id: "test-vault", password: "password-wrapper", recovery: "recovery-wrapper",
    entries: [{ data: "encrypted content" }],
};
const schedule = { project: "demo", uid: "owner", readStatus: jest.fn() };
const show = () => render(<MonthlyBackup schedule={schedule} snapshot={snapshot} />);

test("setup copies only the private script configuration on demand and refreshes status", async () => {
    const fetch = window.fetch;
    const clipboard = navigator.clipboard;
    window.fetch = jest.fn(async () => ({ ok: true, text: async () => "__DIARY_CONFIG__" }));
    navigator.clipboard = { writeText: jest.fn(async () => {}) };
    try {
        schedule.readStatus.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
            state: "active", lastSuccess: { toDate: () => new Date() },
        });
        show();
        const setup = await screen.findByText("Set up monthly backups");
        expect(window.fetch).not.toHaveBeenCalled();
        fireEvent.click(setup);
        await waitFor(() => expect(screen.getByText("Copy Code.gs")).toBeEnabled());
        fireEvent.click(screen.getByText("Copy appsscript.json"));
        await screen.findByText("Copied appsscript.json");
        const config = JSON.parse(navigator.clipboard.writeText.mock.calls[0][0]);
        expect(config.oauthScopes).toContain("https://www.googleapis.com/auth/drive.file");
        expect(config.oauthScopes).not.toContain("https://www.googleapis.com/auth/drive");
        fireEvent.click(screen.getByText("Copy Code.gs"));
        await screen.findByText("Copied Code.gs");
        const code = JSON.parse(navigator.clipboard.writeText.mock.calls[1][0]);
        expect(code).toEqual({
            project: "demo", uid: "owner", owner: expect.any(String), vault: "test-vault", minimum: 1,
        });
        fireEvent.click(screen.getByText("Check status"));
        expect(await screen.findByText(/First of each month/)).toBeInTheDocument();
        expect(screen.getByText(/Last monthly copy/)).toBeInTheDocument();
        expect(screen.queryByText("Set up monthly backups")).toBeNull();
    } finally {
        window.fetch = fetch;
        navigator.clipboard = clipboard;
    }
});

test("failed or delayed monthly runs are visible even after an earlier successful copy", async () => {
    schedule.readStatus.mockResolvedValueOnce({ state: "failed" }).mockResolvedValueOnce({
        state: "active", lastSuccess: { toDate: () => new Date(0) },
    });
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent(/needs attention/);
    fireEvent.click(screen.getByText("Check status"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/overdue/);
});

test("an unavailable status never claims the schedule is running or suggests duplicate setup", async () => {
    schedule.readStatus.mockRejectedValueOnce(new Error("offline"));
    show();
    expect(await screen.findByText(/Can’t check/)).toBeInTheDocument();
    expect(screen.queryByText("Set up monthly backups")).toBeNull();
});
