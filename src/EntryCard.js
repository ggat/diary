import "./Card.css";
import ReactTextareaAutosize from "react-textarea-autosize";

export default function EntryCard({ entry, today, status, onChange, controlled }) {
    const current = entry.day === today;
    const content = controlled ? { value: entry.content } : { defaultValue: entry.content };
    return (
        <div className="card">
            <div className="status" style={{ color: status.color }}>{status.text}</div>
            <div className={`title ${current ? "current" : ""}`}>
                <h2>{entry.dateString}</h2>
                <h3 title={`Day ${entry.day}`}>{entry.day}</h3>
            </div>
            <ReactTextareaAutosize
                className="content"
                aria-label={current ? "Diary entry" : `Diary entry for ${entry.dateString}`}
                spellCheck={controlled ? false : undefined}
                autoComplete="off"
                disabled={entry.day < today - 3 || entry.day > today}
                onChange={onChange}
                {...content}
            />
        </div>
    );
}
