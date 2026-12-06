// What the reader chose in the library charts, the commands that change it,
// and the catalogue state that shows the same works. Choices are length
// bins, years and facet value keys, which all outlast a rebuilt catalogue.

import type { Catalogue } from "../catalogue/catalogue";
import type { FacetValue } from "../catalogue/facets";
import { LENGTH_STARTS } from "../catalogue/facets";
import type { CatalogueState } from "../catalogue/query";
import { DEFAULT_STATE, isLanding, rangeOf, setChoices, setRange } from "../catalogue/query";
import { startOfYear } from "../days";
import type { PickBin, PickKey, YearOf } from "./charts";
import { LENGTH_BINS, PICK_KEYS } from "./charts";
import type { ChartLibrary } from "./recount";

/** From the first value to the last, both included. */
export interface Span {
    first: number;
    last: number;
}

/** The charts whose bins make a range: their choice is a `Span`. */
export type RangeKey = "length" | "year";
export type ChartKey = RangeKey | PickKey;

export interface ChartSelection {
    /** Length bins. */
    length: Span | null;
    yearOf: YearOf;
    /** Years. */
    year: Span | null;
    /** Per pick chart: the facet value keys chosen. */
    picked: Readonly<Record<PickKey, ReadonlySet<string>>>;
}

export const NO_CHART_SELECTION: ChartSelection = {
    length: null,
    yearOf: "published",
    year: null,
    picked: { rating: new Set(), fandom: new Set(), status: new Set(), read: new Set() },
};

function isRangeChart(key: ChartKey): key is RangeKey {
    return key === "length" || key === "year";
}

/** The selection with `span` in a range chart: the same selection when that changes nothing. */
function withSpan(selection: ChartSelection, key: RangeKey, span: Span | null): ChartSelection {
    const current = selection[key];
    const same =
        span === null || current === null
            ? span === current
            : span.first === current.first && span.last === current.last;
    return same ? selection : { ...selection, [key]: span };
}

/** A press on a bar, `value` being its length bin or its year: that bar alone, or nothing when it was the only one
 * chosen. With `extend`, the range from the current choice to that bar. */
export function pressBin(selection: ChartSelection, key: RangeKey, value: number, extend: boolean): ChartSelection {
    const current = selection[key];
    if (extend && current) {
        return withSpan(selection, key, {
            first: Math.min(current.first, value),
            last: Math.max(current.last, value),
        });
    }
    const only = current?.first === value && current.last === value;
    return withSpan(selection, key, only ? null : { first: value, last: value });
}

/** A drag across the bars, from the bar where it started to the bar under the pointer. */
export function brush(selection: ChartSelection, key: RangeKey, anchor: number, value: number): ChartSelection {
    return withSpan(selection, key, { first: Math.min(anchor, value), last: Math.max(anchor, value) });
}

/** A bin is chosen when each of its values is. */
export function isPicked(selection: ChartSelection, key: PickKey, bin: PickBin): boolean {
    const picked = selection.picked[key];
    return bin.keys.every((value) => picked.has(value));
}

/** Chooses a bin's values, or lets them go when the bin is chosen. */
export function pressPick(selection: ChartSelection, key: PickKey, bin: PickBin): ChartSelection {
    const picked = new Set(selection.picked[key]);
    const chosen = isPicked(selection, key, bin);
    for (const value of bin.keys) {
        if (chosen) picked.delete(value);
        else picked.add(value);
    }
    return { ...selection, picked: { ...selection.picked, [key]: picked } };
}

/** Another date for the year chart drops its choice: the years of one date say nothing about the other. */
export function setYearOf(selection: ChartSelection, yearOf: YearOf): ChartSelection {
    return yearOf === selection.yearOf ? selection : { ...selection, yearOf, year: null };
}

export function clearChart(selection: ChartSelection, key: ChartKey): ChartSelection {
    if (isRangeChart(key)) return { ...selection, [key]: null };
    return { ...selection, picked: { ...selection.picked, [key]: new Set() } };
}

export function hasChoice(selection: ChartSelection): boolean {
    return (
        selection.length !== null || selection.year !== null || PICK_KEYS.some((key) => selection.picked[key].size > 0)
    );
}

/** Drops every choice, and keeps the date that the year chart counts. */
export function clearCharts(selection: ChartSelection): ChartSelection {
    return { ...NO_CHART_SELECTION, yearOf: selection.yearOf };
}

/** The catalogue state that shows the works the charts match. Length bins become the length facet's values when
 * their edges meet, else a range of words; years become a range of days. Hidden works stay hidden, as the charts
 * leave them out. */
export function selectionState(
    facets: Catalogue["facets"],
    library: ChartLibrary,
    selection: ChartSelection,
): CatalogueState {
    let state = DEFAULT_STATE;
    if (selection.length) state = withLength(state, facets.length.values, selection.length);
    if (selection.year) {
        const { first, last } = selection.year;
        state = setRange(state, selection.yearOf, { from: startOfYear(first), to: startOfYear(last + 1) });
    }
    state = withFandoms(state, library, selection.picked.fandom);
    for (const key of ["rating", "status", "read"] as const) {
        const known = [...selection.picked[key]].filter((value) => facets[key].index.has(value));
        state = setChoices(state, key, known, "include");
    }
    // A choice that filters nothing still shows the results, not the landing view.
    return isLanding(state) ? { ...state, browseAll: true } : state;
}

/** `values`: the length facet's, one for each of `LENGTH_STARTS`. */
function withLength(state: CatalogueState, values: readonly FacetValue[], { first, last }: Span): CatalogueState {
    const from = LENGTH_BINS[first]!;
    const to = LENGTH_BINS[last + 1];
    const start = LENGTH_STARTS.indexOf(from);
    const end = to === undefined ? LENGTH_STARTS.length : LENGTH_STARTS.indexOf(to);
    if (start < 0 || end <= start) return setRange(state, "length", rangeOf(from > 0 ? from : null, to ?? null));
    return setChoices(
        state,
        "length",
        values.slice(start, end).map((value) => value.key),
        "include",
    );
}

/** The shared bin chooses hundreds of fandoms. Leaving out the few that are not chosen is a shorter address, and it
 * shows the same works when each work the charts count has a fandom, and none has both a chosen fandom and another. */
function withFandoms(state: CatalogueState, { columns, hidden }: ChartLibrary, keys: ReadonlySet<string>) {
    const { facet } = columns.picks.fandom;
    const chosen = new Uint8Array(facet.values.length);
    const included: string[] = [];
    for (const key of keys) {
        const value = facet.index.get(key);
        if (value === undefined) continue;
        chosen[value] = 1;
        included.push(key);
    }
    if (included.length === 0) return state;
    const { offsets, values } = facet.rows;
    const others = new Uint8Array(facet.values.length);
    let same = true;
    for (let row = 0; row < hidden.length && same; row++) {
        if (hidden[row] === 1) continue;
        let hasChosen = false;
        let hasOther = false;
        for (let cursor = offsets[row]!; cursor < offsets[row + 1]!; cursor++) {
            const value = values[cursor]!;
            if (chosen[value] === 1) hasChosen = true;
            else {
                hasOther = true;
                others[value] = 1;
            }
        }
        same = hasChosen !== hasOther;
    }
    const excluded = facet.values.filter((_, value) => others[value] === 1).map((value) => value.key);
    return same && excluded.length < included.length
        ? setChoices(state, "fandom", excluded, "exclude")
        : setChoices(state, "fandom", included, "include");
}
