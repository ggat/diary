import { ownerSource } from "./source";
import { ownerEmail } from "../firebaseConfig";
import { signInWithPopup } from "firebase/auth";
import { collection, getDocs } from "firebase/firestore/lite";

const mockAuth = {};
jest.mock("firebase/app", () => ({ initializeApp: () => ({}) }));
jest.mock("firebase/auth", () => ({
    initializeAuth: () => mockAuth,
    GoogleAuthProvider: class { setCustomParameters() {} },
    signInWithPopup: jest.fn(),
    signOut: async (auth) => { auth.currentUser = null; },
}));
jest.mock("firebase/firestore/lite", () => ({
    getFirestore: () => "test-db",
    collection: jest.fn(() => "all-days"),
    getDocs: jest.fn(async () => ({ docs: [] })),
}));

test("no automatic reads, no unauthorized access and only full unfiltered collection reads", async () => {
    collection.mockReturnValue("all-days");
    getDocs.mockResolvedValue({ docs: [] });
    const source = ownerSource();
    await expect(source.read()).rejects.toThrow();
    for (const user of [
        { email: ownerEmail, emailVerified: false },
        { email: "other@example.com", emailVerified: true },
    ]) {
        mockAuth.currentUser = user;
        signInWithPopup.mockResolvedValueOnce({ user });
        await expect(source.connect()).rejects.toThrow();
        await expect(source.read()).rejects.toThrow();
    }
    mockAuth.currentUser = { email: ownerEmail, emailVerified: true };
    signInWithPopup.mockResolvedValueOnce({ user: mockAuth.currentUser });
    await source.connect();
    expect(getDocs).not.toHaveBeenCalled();
    await source.read();
    expect(collection).toHaveBeenCalledWith("test-db", "days");
    expect(getDocs).toHaveBeenCalledWith("all-days");
    await source.disconnect();
    await expect(source.read()).rejects.toThrow();
    expect(getDocs).toHaveBeenCalledTimes(1);
});
