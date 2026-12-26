import { act, render, screen } from "@testing-library/react";
import "firebase/compat/auth";
import { auth } from "../bootstrap";
import AuthContext from "../contexts/AuthContext";
import Front from "../Front";
import usePaginatedCardList from "../hooks/usePaginatedCardList";
import { firestoreStore } from "./firestoreStore";

jest.mock("../bootstrap", () => ({ auth: {}, ui: { start: jest.fn() } }));
jest.mock("../SignInAnimation", () => () => null);
jest.mock("../hooks/usePaginatedCardList", () => jest.fn());
jest.mock("./firestoreStore", () => ({ firestoreStore: jest.fn() }));
const mockVault = jest.fn();
jest.mock("./Vault", () => (props) => {
    mockVault(props);
    return <>{props.emergency.notice}<div>Locked test gate</div></>;
});

const owner = { uid: "demo", emailVerified: true, email: "g.gatenashvili@gmail.com" };

function session(user, isLoading = false) {
    return (
        <AuthContext.Provider value={{ user, isLoading, auth: {} }}>
            <Front />
        </AuthContext.Provider>
    );
}

test("no storage is queried during authentication or for a non-owner", () => {
    const { rerender } = render(session(null, true));
    rerender(session({ ...owner, emailVerified: false }));
    rerender(session({ ...owner, email: "other@example.com" }));
    expect(screen.getByText(/no rights/)).toBeInTheDocument();
    expect(firestoreStore).not.toHaveBeenCalled();
    expect(usePaginatedCardList).not.toHaveBeenCalled();
});

test("the encrypted build mounts only the owner vault, and unmounts it on sign-out", () => {
    const previous = process.env.REACT_APP_ENCRYPTED_DIARY;
    process.env.REACT_APP_ENCRYPTED_DIARY = "true";
    try {
        const { rerender } = render(session(owner));
        expect(screen.getByText("Locked test gate")).toBeInTheDocument();
        expect(firestoreStore).toHaveBeenCalledWith(undefined, "demo");
        expect(usePaginatedCardList).not.toHaveBeenCalled();
        expect(screen.queryByText("Export")).toBeNull();
        rerender(session(null, true));
        expect(screen.queryByText("Locked test gate")).toBeNull();
    } finally {
        if (previous === undefined) delete process.env.REACT_APP_ENCRYPTED_DIARY;
        else process.env.REACT_APP_ENCRYPTED_DIARY = previous;
    }
});

test("external sign-out retains encrypted emergency copies only for the returning owner", () => {
    const { rerender } = render(session(owner));
    const { emergency } = mockVault.mock.calls[0][0];
    act(() => emergency.keep({ proof: { data: "synthetic" } }));
    expect(screen.getByText("Save emergency backup 1")).toBeInTheDocument();
    rerender(session(null));
    expect(screen.queryByText("Save emergency backup 1")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Sign back in");
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    rerender(session({ ...owner, uid: "different" }));
    expect(screen.queryByText("Save emergency backup 1")).toBeNull();
    rerender(session(owner));
    expect(screen.getByText("Save emergency backup 1")).toBeInTheDocument();
});

test("a failed emergency copy is acknowledged separately from valid downloads", async () => {
    render(session(owner));
    const { emergency } = mockVault.mock.calls[0][0];
    await act(async () => {
        emergency.keep({ proof: { data: "synthetic" } });
        emergency.keep(Promise.reject(new Error("unavailable")));
    });
    expect(screen.getByText(/No copy of that draft/)).toBeInTheDocument();
    act(() => screen.getByText("Acknowledge missing copy").click());
    expect(screen.queryByText(/No copy of that draft/)).toBeNull();
    expect(screen.getByText("Save emergency backup 1")).toBeEnabled();
    expect(screen.getByText("I saved all copies")).toBeDisabled();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
});

test("Drive authorization is on demand and requires the same verified Google account", async () => {
    const reauthenticateWithPopup = jest.fn();
    const user = { ...owner, reauthenticateWithPopup };
    auth.currentUser = user;
    render(session(user));
    const { authorizeDrive } = mockVault.mock.calls[0][0];
    expect(reauthenticateWithPopup).not.toHaveBeenCalled();
    const credential = { accessToken: "synthetic-token" };
    reauthenticateWithPopup.mockResolvedValue({ user, credential });
    await expect(authorizeDrive()).resolves.toEqual("synthetic-token");
    const [provider] = reauthenticateWithPopup.mock.calls[0];
    expect(provider.providerId).toBe("google.com");
    expect(provider.getScopes().filter((scope) => scope.includes("/auth/drive")))
        .toEqual(["https://www.googleapis.com/auth/drive.file"]);
    for (const result of [
        { user: { ...owner, uid: "different" }, credential },
        { user: { ...owner, emailVerified: false }, credential },
        { user, credential: null },
    ]) {
        reauthenticateWithPopup.mockResolvedValueOnce(result);
        await expect(authorizeDrive()).rejects.toThrow();
    }
    auth.currentUser = null;
    await expect(authorizeDrive()).rejects.toThrow();
});
