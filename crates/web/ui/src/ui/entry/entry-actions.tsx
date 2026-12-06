import type { ReadEventDto } from "@rawr/types/ReadEventDto";
import { useState } from "react";
import type { Work } from "../../lib/catalogue/work";
import { dayToIso, isoToDays } from "../../lib/days";
import { serverState } from "../../lib/sync/sync";
import { describeFailure, formatDay } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { useSay } from "../said";
import { useStore } from "../use-store";
import type { Outcome } from "./get-work";
import { GetWork, NEEDS_SERVER, useExport } from "./get-work";

/** What you can do with the work, always in reach. All but opening it on AO3 need the server. */
export function EntryActions({ work }: { work: Work }) {
    const { reads, sync, todayStore } = useApp();
    const say = useSay();
    const server = serverState(useStore(sync.syncStore));
    const today = dayToIso(useStore(todayStore));
    const [busy, setBusy] = useState(false);
    const { exporting, exportWork } = useExport();
    const [outcome, setOutcome] = useState<Outcome | null>(null);
    const [date, setDate] = useState(today);
    const [chapterUpdate, setChapterUpdate] = useState(false);
    const unavailable = server !== "reachable" || busy || exporting;

    const undoRead = async (event: ReadEventDto) => {
        const result = await reads.undo(event);
        if (result.kind === "ok") return;
        say(`Undo failed: ${describeFailure(result)}`, { label: "Try again", run: () => void undoRead(event) });
    };
    const markRead = async () => {
        const event: ReadEventDto = { work_id: work.id, date: date || today, chapter_update: chapterUpdate };
        setBusy(true);
        const result = await reads.record(event);
        setBusy(false);
        if (result.kind !== "ok") {
            setOutcome({ text: `Couldn’t mark as read: ${describeFailure(result)}.`, failed: true });
            return;
        }
        setOutcome(null);
        setChapterUpdate(false);
        const what = event.chapter_update ? "New chapter marked as read" : "Marked as read";
        say(`${what} on ${formatDay(isoToDays(event.date))}.`, { label: "Undo", run: () => void undoRead(event) });
    };

    return (
        <footer>
            <output hidden={outcome === null} data-state={outcome?.failed ? "failed" : undefined}>
                {outcome?.text}
            </output>
            <menu aria-label="Actions">
                <GetWork work={work} busy={busy || exporting} onExport={() => void exportWork(work).then(setOutcome)} />
                <li>
                    <a href={`https://archiveofourown.org/works/${work.id}`} target="_blank" rel="noopener noreferrer">
                        <Icon name="ext" />
                        <span>Open on AO3</span>
                    </a>
                </li>
                <li>
                    <button
                        className="quiet"
                        type="button"
                        disabled={unavailable}
                        title={server === "reachable" ? undefined : NEEDS_SERVER}
                        onClick={() => void markRead()}
                    >
                        <Icon name="check" />
                        <span>Mark as read</span>
                    </button>
                </li>
            </menu>
            <fieldset aria-label="The read to mark" disabled={unavailable}>
                <label>
                    Read on
                    <input type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} />
                </label>
                <label>
                    <input
                        type="checkbox"
                        checked={chapterUpdate}
                        onChange={(event) => setChapterUpdate(event.target.checked)}
                    />
                    New chapter only
                </label>
            </fieldset>
            {server === "offline" && <small>Downloading, exporting and marking as read need the library server.</small>}
        </footer>
    );
}
