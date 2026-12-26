import { useEffect, useState } from "react";
import { ownerEmail } from "../../firebaseConfig";
import manifest from "./appsscript.json";
import scriptUrl from "./Code.gs";

function CopyButton({ name, value }) {
    const [copied, setCopied] = useState(false);
    const [manual, setManual] = useState(false);
    async function copy() {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
        } catch {
            setManual(true);
        }
    }
    return (
        <>
            <button onClick={copy} disabled={!value}>{copied ? "Copied " : "Copy "}{name}</button>
            {manual && <textarea aria-label={name} readOnly value={value} onFocus={e => e.target.select()} />}
        </>
    );
}

function Setup({ schedule, snapshot }) {
    const [code, setCode] = useState("");
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Etc/UTC";
    useEffect(() => {
        const controller = new AbortController();
        fetch(scriptUrl, { signal: controller.signal, redirect: "error" }).then(async response => {
            const template = await response.text();
            if (!response.ok || !template.includes("__DIARY_CONFIG__")) throw new Error();
            // Bind this private installation to the opened vault. No unlock credentials or entries.
            const config = {
                project: schedule.project, uid: schedule.uid, owner: ownerEmail,
                vault: snapshot.id, minimum: snapshot.entries.length,
            };
            setCode(template.replace("__DIARY_CONFIG__", () => JSON.stringify(config)));
        }).catch(() => { if (!controller.signal.aborted) setCode(null); });
        return () => controller.abort();
    }, [schedule, snapshot]);
    if (code === null) return <p role="alert">Couldn’t load setup. Reload and try again.</p>;
    return (
        <div className="schedule-setup">
            <p>Use a computer for this one-time setup. Keep the script private. Google’s database permission
                can cover other projects you manage. This script reads your encrypted diary and writes only backup status.</p>
            <ol>
                <li>Open a <a href="https://script.new" target="_blank" rel="noreferrer">new Google Apps Script</a> with
                    the diary owner’s account. Name it “Private Diary Backup”.</li>
                <li>In Project Settings, turn on “Show appsscript.json manifest file in editor”.
                    Return to Editor. Replace all of appsscript.json with this configuration and save.
                    <CopyButton name="appsscript.json" value={JSON.stringify({ ...manifest, timeZone: zone }, null, 2)} />
                </li>
                <li>Replace all of Code.gs with this script and save.
                    <CopyButton name="Code.gs" value={code} />
                </li>
                <li>Select <strong>install</strong> and click Run. Review and grant all requested permissions.
                    If you missed a permission, run <strong>install</strong> again in the same project.</li>
                <li>Return here and select Check status. To pause later, run <strong>stop</strong> in the same project.</li>
            </ol>
            <p>The first copy runs immediately, then on the first of each month around 3 am ({zone}).
                The Private Diary folder keeps the latest 12 monthly files and the first copy of each year.
                Older scheduled copies move to Trash only after a successful check.</p>
        </div>
    );
}

export default function MonthlyBackup({ schedule, snapshot }) {
    const [status, setStatus] = useState(null);
    const [request, setRequest] = useState(0);
    const [setup, setSetup] = useState(false);
    useEffect(() => {
        let active = true;
        setStatus(null);
        schedule.readStatus().then(data => {
            if (active) setStatus(data || { state: "off" });
        }).catch(() => { if (active) setStatus({ state: "unknown" }); });
        return () => { active = false; };
    }, [schedule, request]);

    const last = status?.lastSuccess?.toDate?.();
    const overdue = status?.state === "active" && (!last || Date.now() - last.getTime() > 32 * 86400000);
    const descriptions = {
        off: "Off · Run setup to create your first monthly copy.",
        active: "On · First of each month, even when the diary is closed.",
        failed: "Backup needs attention. Open your private script and run install again.",
        stopped: "Paused · Run install in your existing script to resume.",
        unknown: "Can’t check the schedule right now.",
    };
    const warning = overdue || status?.state === "failed";
    return (
        <section className="monthly-backup" aria-label="Monthly backups">
            <h3>Monthly backups</h3>
            <p className={warning ? "problem" : ""} role={warning ? "alert" : "status"}>
                {!status ? "Checking schedule…" : overdue ? "Backup overdue. Check the trigger in your private script."
                    : descriptions[status.state] || descriptions.unknown}
            </p>
            {last && <p>Last monthly copy · {last.toLocaleDateString()}</p>}
            {status?.state === "active" && <p>Saved in Private Diary. Run stop in your script to pause.</p>}
            <div className="actions">
                {status?.state === "off" && <button aria-expanded={setup} onClick={() => setSetup(!setup)}>
                    {setup ? "Hide setup" : "Set up monthly backups"}
                </button>}
                <button disabled={!status} onClick={() => setRequest(n => n + 1)}>Check status</button>
            </div>
            {setup && status?.state === "off" && <Setup schedule={schedule} snapshot={snapshot} />}
        </section>
    );
}
