// "Likely updated since archived": an estimate from a work's own dates,
// never from AO3. The index has no chapter dates, so the gap between
// chapters is an average over the most recent stretch of known points.

import type { Day } from "../days";

/** A work in progress with no update for longer than this is stale. */
export const STALE_DAYS = 730;

/** The day before which a work in progress with no update is stale. */
export function staleBefore(today: Day): Day {
    return today - STALE_DAYS;
}

export function isStale(updated: Day, today: Day): boolean {
    return updated < staleBefore(today);
}

/** One known state of a work: on this day it had this many chapters. */
export interface CadencePoint {
    day: Day;
    chapters: number;
}

export interface CadenceWork {
    complete: boolean;
    published: Day;
    updated: Day;
    chapters: number;
    /** The other versions held, oldest first. */
    history: readonly CadencePoint[];
}

export interface Cadence {
    /** Average days between chapters. */
    gap: number;
    /** When the next chapter was due: one gap after the last update. */
    due: Day;
    /** Whole gaps since the last update. */
    overdue: number;
    /** Past due, but by no more than three gaps. */
    likely: boolean;
}

/** How many earlier points, at most, the average looks back over. */
const STRETCH = 3;

/** `null` for a complete, one-chapter or stale work, or when the dates give no forward gap. */
export function estimateCadence(work: CadenceWork, today: Day): Cadence | null {
    if (work.complete || work.chapters < 2 || isStale(work.updated, today)) return null;
    // A point on or after the update, or with as many chapters, is a
    // deletion notice or a re-post: it says nothing about the rhythm.
    const earlier = [
        { day: work.published, chapters: 1 },
        ...work.history.filter((point) => point.day < work.updated && point.chapters < work.chapters),
    ];
    const from = earlier[Math.max(0, earlier.length - STRETCH)]!;
    const gap = (work.updated - from.day) / (work.chapters - from.chapters);
    if (gap <= 0) return null;
    const late = (today - work.updated) / gap;
    return { gap, due: Math.floor(work.updated + gap), overdue: Math.floor(late), likely: late > 1 && late <= 3 };
}
