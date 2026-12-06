// Which values a facet's group shows, and in what order.

import type { Facet } from "./facets";
import type { Choice } from "./query";
import { normalise } from "./search";

/** At most this many values while a long group is expanded; its filter box narrows the rest. */
const EXPANDED = 60;

export interface ValueList {
    /** Indices into the facet's values, in the order to show them. */
    shown: number[];
    /** How many values with works `shown` leaves out. */
    more: number;
    /** How many values have works. */
    withWorks: number;
}

/** A long group (`top` above 0) shows its chosen values, then its largest others: `top` of them, or more while it
 * is expanded, narrowed by the filter text. A short group shows every value in order. */
export function listValues(
    facet: Facet,
    counts: Uint32Array,
    chosen: ReadonlyMap<string, Choice> | undefined,
    options: { top: number; expanded: boolean; filter: string },
): ValueList {
    const all = facet.values.map((_, index) => index);
    const withWorks = all.filter((index) => counts[index]! > 0).length;
    if (options.top === 0) return { shown: all, more: 0, withWorks };
    const isChosen = (index: number) => chosen?.has(facet.values[index]!.key) ?? false;
    const needle = options.expanded ? normalise(options.filter).trim() : "";
    const rest = all
        .filter(
            (index) =>
                !isChosen(index) &&
                counts[index]! > 0 &&
                (needle === "" || normalise(facet.values[index]!.label).includes(needle)),
        )
        .sort((a, b) => counts[b]! - counts[a]! || a - b);
    const limit = options.expanded ? EXPANDED : options.top;
    return {
        shown: [...all.filter(isChosen), ...rest.slice(0, limit)],
        more: Math.max(0, rest.length - limit),
        withWorks,
    };
}
