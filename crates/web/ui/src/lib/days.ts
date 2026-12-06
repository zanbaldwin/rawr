// Calendar days as the index sends them. Today is always a parameter: the
// core never reads the clock.

/** Days since the Unix epoch (UTC midnight): the wire format of `published`, `updated` and read dates. */
export type Day = number;

const DAY_MS = 86_400_000;

/** The reader's own calendar date, in their time zone, as a `Day`. */
export function localToday(now: Date): Day {
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS;
}

/** A well-formed `YYYY-MM-DD` → `Day`. Use `parseDay` for text that a person typed. */
export function isoToDays(iso: string): Day {
    const [year, month, day] = iso.split("-").map(Number);
    return Date.UTC(year!, month! - 1, day!) / DAY_MS;
}

/** Untrusted text → `Day`, or `null` unless it is a real `YYYY-MM-DD` date. */
export function parseDay(text: string): Day | null {
    const day = isoToDays(text);
    return Number.isInteger(day) && dayToIso(day) === text ? day : null;
}

export function dayToIso(day: Day): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The UTC day of a Unix-seconds timestamp, such as `added`. */
export function dayOfSeconds(unixSeconds: number): Day {
    return Math.floor(unixSeconds / 86_400);
}

/** The UTC calendar year that a day falls in. */
export function yearOf(day: Day): number {
    return new Date(day * DAY_MS).getUTCFullYear();
}

/** The first day of a year. */
export function startOfYear(year: number): Day {
    return Date.UTC(year, 0, 1) / DAY_MS;
}

/** The first day of the month that a day falls in, `months` months later. */
export function startOfMonth(day: Day, months = 0): Day {
    const date = new Date(day * DAY_MS);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1) / DAY_MS;
}
