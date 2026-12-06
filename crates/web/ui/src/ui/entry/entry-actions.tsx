import type { ReadEventDto } from "@rawr/types/ReadEventDto";
import { useState } from "react";
import { epubUrl } from "../../lib/api/client";
import type { Work } from "../../lib/catalogue/work";
import { dayToIso, isoToDays } from "../../lib/days";
import { describeExport, describeFailure, formatDay } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { useSay } from "../said";
import { useStore } from "../use-store";

const NEEDS_SERVER = "Needs the library server";

/** What you can do with the work, always in reach. All but opening it on AO3 need the server. */
export function EntryActions({ work }: { work: Work }) {
    const { api, reads, sync, todayStore } = useApp();
    const say = useSay();
    const { online } = useStore(sync.syncStore);
    const today = dayToIso(useStore(todayStore));
    const [busy, setBusy] = useState(false);
    const [outcome, setOutcome] = useState<{ text: string; failed: boolean } | null>(null);
    const [date, setDate] = useState(today);
    const [chapterUpdate, setChapterUpdate] = useState(false);
    const unavailable = !online || busy;

    const exportVersion = async () => {
        setBusy(true);
        const result = await api.exportVersion(work.cid);
        setOutcome({ text: describeExport(result), failed: result.kind !== "ok" });
        setBusy(false);
    };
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
                <li>
                    <a
                        href={online ? epubUrl(work.cid) : undefined}
                        target="_blank"
                        rel="noopener"
                        aria-disabled={!online || undefined}
                        title={online ? undefined : NEEDS_SERVER}
                    >
                        <Icon name="import" />
                        <span>Download EPUB</span>
                    </a>
                </li>
                <li>
                    <button
                        type="button"
                        disabled={unavailable}
                        title={online ? undefined : NEEDS_SERVER}
                        onClick={() => void exportVersion()}
                    >
                        <Icon name="send" />
                        <span>Export to target</span>
                    </button>
                </li>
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
                        title={online ? undefined : NEEDS_SERVER}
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
            {!online && <small>Downloading, exporting and marking as read need the library server.</small>}
        </footer>
    );
}
