import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Backup from "./Backup";
import { createVault } from "../vault/crypto";
import { createCopy, verifyCopies } from "./workflow";

jest.mock("../vault/crypto", () => ({ createVault: jest.fn() }));
jest.mock("./workflow", () => ({
    BackupError: class extends Error {},
    createCopy: jest.fn(),
    verifyCopies: jest.fn(),
}));

function click(name) {
    fireEvent.click(screen.getByRole("button", { name }));
}

test("backup actions require explicit user input and finish with only a count", async () => {
    const source = { connect: jest.fn(), read: jest.fn() };
    const password = "synthetic UI password";
    const secret = "sample-key";
    const archive = "encrypted fixture";
    const empty = { entries: [] };
    createVault.mockResolvedValue({ snapshot: empty, secret });
    createCopy.mockResolvedValue(archive);
    verifyCopies.mockResolvedValue(42);
    URL.createObjectURL = jest.fn(() => "blob:synthetic-test");
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    // jsdom's FormData does not implement File.text(). Supply the two selected test files.
    const get = FormData.prototype.get;
    jest.spyOn(FormData.prototype, "get").mockImplementation(function (key) {
        if (key === "secret") return { text: async () => secret };
        if (key === "backup") return { text: async () => archive };
        return get.call(this, key);
    });

    render(<Backup source={source} />);
    expect(source.connect).not.toHaveBeenCalled();
    click("Sign in with Google");
    await screen.findByText("Protect your backup");
    expect(source.read).not.toHaveBeenCalled();
    for (const label of ["New master password", "Confirm password"]) {
        fireEvent.change(screen.getByLabelText(label), { target: { value: password } });
    }
    click("Create recovery key");
    await screen.findByText("Save your recovery key");
    expect(screen.getByText("Read diary and create encrypted backup")).toBeDisabled();
    click("Download recovery key");
    expect(createCopy).not.toHaveBeenCalled();
    fireEvent.submit(screen.getByLabelText("Recovery key file").form);
    await screen.findByText("Save your backup");
    expect(createCopy).toHaveBeenCalledWith(source, empty, secret);
    click("Download encrypted backup");
    expect(verifyCopies).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Master password"), { target: { value: password } });
    fireEvent.submit(screen.getByLabelText("Encrypted backup file").form);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("All 42 entries matched"));
    expect(verifyCopies).toHaveBeenCalledWith(source, archive, password, secret, archive);
    expect(screen.queryByLabelText("Master password")).toBeNull();
    expect(document.body.textContent).not.toContain(secret);
    expect(document.body.textContent).not.toContain(archive);
    jest.restoreAllMocks();
});
