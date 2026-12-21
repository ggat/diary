import "./Front.css";
import { useContext, useEffect, useRef, useState } from "react";
import CurrentDayContext from "./contexts/CurrentDayContext";
import { currentDay as getToday, tsToDays } from "./utils/current-day";
import { dayToDateTimeObj, toDateString } from "./utils/day-to-date-time-obj";
import useDetectScrollToBottom from "./hooks/useDetectScrollToBottom";
import Skull from "./icons/Skull";

function DiaryAccount({ author, signOut, busy }) {
    const [open, setOpen] = useState(false);
    const account = useRef(null);
    const toggle = useRef(null);

    useEffect(() => {
        if (!open) return;
        function dismiss(event) {
            if (!account.current?.contains(event.target)) setOpen(false);
        }
        function escape(event) {
            if (event.key === "Escape") {
                setOpen(false);
                toggle.current?.focus();
            }
        }
        document.addEventListener("pointerdown", dismiss);
        document.addEventListener("focusin", dismiss);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", dismiss);
            document.removeEventListener("focusin", dismiss);
            document.removeEventListener("keydown", escape);
        };
    }, [open]);

    if (!signOut) return <h1 className="diary-brand"><Skull />{author}</h1>;
    return (
        <div className="diary-account" ref={account}>
            <h1>
                <button type="button" ref={toggle} className="diary-brand" aria-label="Diary account"
                    aria-expanded={open} onClick={() => setOpen(!open)}>
                    <Skull />
                    Diary
                    <svg aria-hidden="true" className="account-chevron" width="16" height="16" viewBox="0 0 16 16">
                        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.7"
                            strokeLinecap="round" strokeLinejoin="round" fill="none" />
                    </svg>
                </button>
            </h1>
            {open && (
                <div className="account-panel">
                    <div>{author}</div>
                    <button type="button" disabled={busy} onClick={signOut}>Sign out</button>
                </div>
            )}
        </div>
    );
}

function timeline(entries, today) {
    const days = new Map(entries.map((e) => [e.day, e.content]));
    const dates = new Set([today, today - 1, today - 2, today - 3]);
    for (const { day, content } of entries) {
        if (content) dates.add(day);
    }
    const items = [];
    let previous;
    for (const day of [...dates].sort((a, b) => b - a)) {
        if (previous - day > 1) {
            items.push({ type: "gap", count: previous - day - 1, fromDay: previous - 1 });
        }
        items.push({ day, content: days.get(day) ?? "", dateString: toDateString(dayToDateTimeObj(day)) });
        previous = day;
    }
    const earliest = entries[entries.length - 1]?.day;
    if (earliest < previous) {
        items.push({ type: "gap", count: previous - earliest, fromDay: previous - 1 });
    }
    return items;
}

export default function Timeline({ author, signOut, busy, actions, notice, entries, ready = true, loading, loadMore, children }) {
    const today = useContext(CurrentDayContext) ?? getToday();
    const totalDays = 365 * 72;
    const daysPassed = today - tsToDays(629775360000);
    const daysLeft = totalDays - daysPassed;
    useDetectScrollToBottom(loadMore);

    return (
        <div className="container">
            <header className="header">
                <div className="header-top">
                    <DiaryAccount author={author} signOut={signOut} busy={busy} />
                    {actions && <div className="header-actions">{actions}</div>}
                </div>
                {notice && <div className="export-error">{notice}</div>}
                <div className="progress" role="img" aria-label={`${daysPassed} days passed, ${daysLeft} days left`}>
                    <div className="progress-numbers">
                        <div title="Days passed">{daysPassed}</div>
                        <div title="Days left">{daysLeft}</div>
                    </div>
                    <div
                        className="progress-inner"
                        style={{
                            width: `${(daysPassed / totalDays) * 100}%`,
                        }}
                    ></div>
                </div>
            </header>
            {loading && <div className="loading-indicator">Loading...</div>}
            <div className="list">
                {ready && timeline(entries, today).map((item) =>
                    item.type === "gap" ? (
                        <div className="gap-indicator" key={`gap-${item.fromDay}`}>
                            <div className="gap-line"></div>
                            <span>{item.count} {item.count === 1 ? "day" : "days"} skipped</span>
                            <div className="gap-line"></div>
                        </div>
                    ) : children(item, today)
                )}
            </div>
            {loadMore && <button className="load-more-btn" disabled={loading} onClick={loadMore}>Load More...</button>}
        </div>
    );
}
