import { fireEvent, render, screen } from "@testing-library/react";
import Timeline from "./Timeline";
import CurrentDayContext from "./contexts/CurrentDayContext";
import EntryCard from "./EntryCard";

test("the account stays private until opened and sign-out requires a separate click", () => {
    const signOut = jest.fn();
    const author = "synthetic-account-with-a-very-long-name@example.com";
    const view = busy => (
        <Timeline author={author} signOut={signOut} busy={busy} entries={[]} ready={false}
            actions={<button>Lock</button>} />
    );
    const { rerender } = render(view(false));
    const account = screen.getByRole("button", { name: "Diary account" });
    expect(screen.queryByText(author)).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    fireEvent.click(account);
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.getByText(author)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(account).toHaveFocus();
    expect(account).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(account);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Lock" }));
    expect(screen.queryByText(author)).toBeNull();
    fireEvent.click(account);
    rerender(view(true));
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDisabled();
    rerender(view(false));
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalledTimes(1);
});

test("timeline keeps recent dates editable and collapses skipped days", () => {
    const loadMore = jest.fn();
    const { unmount } = render(
        <CurrentDayContext.Provider value={100}>
            <Timeline author="Test diary" loadMore={loadMore} entries={[
                { day: 99, content: "recent synthetic" },
                { day: 80, content: "earlier synthetic" },
            ]}>
                {(entry, today) => <EntryCard key={entry.day} entry={entry} today={today}
                    controlled status={{}} onChange={() => {}} />}
            </Timeline>
        </CurrentDayContext.Provider>
    );
    expect(screen.getByDisplayValue("recent synthetic")).toBeEnabled();
    expect(screen.getByDisplayValue("earlier synthetic")).toBeDisabled();
    expect(screen.getByText("16 days skipped")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Load More..."));
    expect(loadMore).toHaveBeenCalledTimes(1);
    unmount();
    fireEvent.scroll(window);
    expect(loadMore).toHaveBeenCalledTimes(1);
});
