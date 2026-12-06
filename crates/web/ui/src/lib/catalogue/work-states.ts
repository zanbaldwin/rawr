// What the reader's own read log and today's date say about each work.

import type { Day } from "../days";
import type { Library } from "../library/library";
import type { ReadSummary } from "../sync/reads";
import type { Cadence, CadencePoint } from "./cadence";
import { estimateCadence, isStale } from "./cadence";

export const STATUSES = ["complete", "progress", "stale"] as const;
export type Status = (typeof STATUSES)[number];

export const READ_STATES = ["unread", "read", "updated"] as const;
/** `updated`: a newer version landed after the last read. */
type ReadState = (typeof READ_STATES)[number];

const COMPLETE = STATUSES.indexOf("complete");
const PROGRESS = STATUSES.indexOf("progress");
const STALE = STATUSES.indexOf("stale");
const READ = READ_STATES.indexOf("read");
const UPDATED = READ_STATES.indexOf("updated");

/** Per row; `status` and `read` hold indices into `STATUSES` and `READ_STATES`. */
export interface WorkStates {
    status: Uint8Array;
    read: Uint8Array;
    /** The day of the last read; only meaningful for a row that has been read. */
    lastRead: Int32Array;
    /** By row, only for the works in progress that have an estimate. */
    cadence: ReadonlyMap<number, Cadence>;
}

export interface WorkState {
    status: Status;
    read: ReadState;
    lastRead: Day | null;
    cadence: Cadence | null;
}

/** `addedDays`: the day each row's newest version landed. */
export function buildWorkStates(
    library: Library,
    addedDays: Int32Array,
    reads: ReadonlyMap<number, ReadSummary>,
    today: Day,
): WorkStates {
    const count = library.count;
    const status = new Uint8Array(count);
    const read = new Uint8Array(count);
    const lastRead = new Int32Array(count);
    const cadence = new Map<number, Cadence>();
    const { history } = library;
    for (let row = 0; row < count; row++) {
        const complete = library.complete[row] === 1;
        const updated = library.updated[row]!;
        status[row] = complete ? COMPLETE : isStale(updated, today) ? STALE : PROGRESS;

        const summary = reads.get(library.id[row]!);
        if (summary) {
            lastRead[row] = summary.last;
            read[row] = addedDays[row]! > summary.last ? UPDATED : READ;
        }

        // Only a work in progress can have an estimate: skip collecting the others' points.
        if (status[row] !== PROGRESS) continue;
        const points: CadencePoint[] = [];
        for (let cursor = history.offsets[row]!; cursor < history.offsets[row + 1]!; cursor++) {
            points.push({ day: history.updated[cursor]!, chapters: history.chapters[cursor]! });
        }
        const estimate = estimateCadence(
            {
                complete,
                published: library.published[row]!,
                updated,
                chapters: library.chapters[row]!,
                history: points,
            },
            today,
        );
        if (estimate) cadence.set(row, estimate);
    }
    return { status, read, lastRead, cadence };
}

export function workState(states: WorkStates, row: number): WorkState {
    const read = READ_STATES[states.read[row]!]!;
    return {
        status: STATUSES[states.status[row]!]!,
        read,
        lastRead: read === "unread" ? null : states.lastRead[row]!,
        cadence: states.cadence.get(row) ?? null,
    };
}
