import type { ReactNode } from "react";
import type { Day } from "../lib/days";
import { dayToIso } from "../lib/days";
import { formatDay, formatMoment } from "../lib/wording";

/** A calendar day as <time>, in the words given or as a short date. */
export function Time({ day, children }: { day: Day; children?: ReactNode }) {
    return <time dateTime={dayToIso(day)}>{children ?? formatDay(day)}</time>;
}

/** A moment in Unix seconds as <time>, in the words given or as the reader's own date and time. */
export function Moment({ seconds, children }: { seconds: number; children?: ReactNode }) {
    return <time dateTime={new Date(seconds * 1000).toISOString()}>{children ?? formatMoment(seconds)}</time>;
}
