// The year bins of the charts that count by year. Works dated before AO3
// opened (imported from older archives) share one bin, so that a few old
// dates do not stretch a chart over decades of empty years. That bin is
// the year before AO3 opened: the bins stay one run of whole numbers.

import type { Range } from "../catalogue/query";
import type { Day } from "../days";
import { isoToDays, startOfYear, yearOf } from "../days";

export const AO3_OPENED: Day = isoToDays("2008-10-03");
/** The bin of every date before AO3 opened. */
export const PRE_AO3 = 2007;

export function yearBinOf(day: Day): number {
    return day < AO3_OPENED ? PRE_AO3 : yearOf(day);
}

/** The first day of a bin; `null` for the pre-AO3 bin, which has no start. */
function binStart(year: number): Day | null {
    return year <= PRE_AO3 ? null : Math.max(startOfYear(year), AO3_OPENED);
}

/** The days of the bins from `first` to `last`, both included. */
export function yearBinRange(first: number, last: number): Range {
    const from = binStart(first);
    const to = last <= PRE_AO3 ? AO3_OPENED : startOfYear(last + 1);
    return from === null ? { to } : { from, to };
}

export function yearBinLabel(year: number): string {
    return year <= PRE_AO3 ? "pre-AO3" : String(year);
}
