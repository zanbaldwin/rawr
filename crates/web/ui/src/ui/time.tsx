import type { ReactNode } from "react";
import type { Day } from "../lib/days";
import { dayToIso } from "../lib/days";
import { formatDay } from "../lib/wording";

/** A calendar day as <time>, in the words given or as a short date. */
export function Time({ day, children }: { day: Day; children?: ReactNode }) {
    return <time dateTime={dayToIso(day)}>{children ?? formatDay(day)}</time>;
}
