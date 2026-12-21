import { fireEvent, render, screen } from "@testing-library/react";
import Migration from "./Migration";

jest.mock("../backup/workflow", () => ({ BackupError: class extends Error {} }));

function files() {
    const get = FormData.prototype.get;
    jest.spyOn(FormData.prototype, "get").mockImplementation(function (key) {
        if (key === "secret") return { text: async () => "synthetic key" };
        if (key === "backup") return { text: async () => "synthetic file" };
        return get.call(this, key);
    });
}
afterEach(() => jest.restoreAllMocks());

test("sign-in alone never copies, then verified success clears the owner form", async () => {
    files();
    const session = { connect: jest.fn(), disconnect: jest.fn() };
    const run = jest.fn().mockResolvedValue(207);
    render(<Migration session={session} run={run} />);
    fireEvent.click(screen.getByText("Sign in with Google"));
    await screen.findByText("Copy your encrypted diary");
    expect(run).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Master password"), { target: { value: "synthetic password" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByLabelText("Master password").form);
    await screen.findByText("Migration verified");
    expect(run).toHaveBeenCalledWith("synthetic file", "synthetic password", "synthetic key", expect.any(Function));
    expect(screen.queryByLabelText("Master password")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("207 entries");
    expect(document.body.textContent).not.toContain("synthetic");
});

test("a server failure never shows a success message or SDK details", async () => {
    files();
    const run = jest.fn().mockRejectedValue(new Error("sensitive failure detail"));
    render(<Migration session={{ connect: jest.fn() }} run={run} />);
    fireEvent.click(screen.getByText("Sign in with Google"));
    const field = await screen.findByLabelText("Master password");
    fireEvent.submit(field.form);
    expect(await screen.findByRole("alert")).toHaveTextContent("Verification did not finish");
    expect(document.body.textContent).not.toContain("sensitive failure detail");
    expect(screen.queryByText("Migration verified")).toBeNull();
});
