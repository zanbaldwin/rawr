import { useState } from "react";
import { reads } from "../data/instance";
import { useSyncState } from "../hooks/useSync";
import { dayToIso, localToday } from "../lib/days";
import { showReadToast } from "./ReadToast";

interface Props {
    workId: number;
}

/** Records a read of one work. Needs the server: there is no offline
 * queue, so the controls are disabled while offline. */
export function ReadControls({ workId }: Props) {
    const online = useSyncState().online;
    const today = dayToIso(localToday(new Date()));
    const [date, setDate] = useState(today);
    const [chapterUpdate, setChapterUpdate] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const mark = async () => {
        const event = { work_id: workId, date: date || today, chapter_update: chapterUpdate };
        setPending(true);
        setError(null);
        await reads.record(event).then(
            () => {
                showReadToast(event);
                setChapterUpdate(false);
            },
            (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
        );
        setPending(false);
    };

    return (
        <>
            <fieldset>
                <button type="button" disabled={!online || pending} onClick={() => void mark()}>
                    {online ? "Mark as read" : "Mark as read (needs the library server)"}
                </button>
                <input
                    type="date"
                    aria-label="Date read"
                    value={date}
                    max={today}
                    disabled={!online || pending}
                    onChange={(e) => setDate(e.target.value)}
                />
                <label>
                    <input
                        type="checkbox"
                        checked={chapterUpdate}
                        disabled={!online || pending}
                        onChange={(e) => setChapterUpdate(e.target.checked)}
                    />
                    New chapter only
                </label>
            </fieldset>
            {error && <small>Couldn’t mark as read: {error}</small>}
        </>
    );
}
