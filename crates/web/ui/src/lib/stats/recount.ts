// The linked charts' counts. The library's count of each bin, the
// hatching, changes only with the catalogue and the hidden works. A choice
// takes one more pass over the works: each chart counts the works that pass
// every other chart's choice, so that its own bars still show what choosing
// another bar would give. Hidden works are left out, as they are from the
// catalogue's counts.

import type { Facet } from "../catalogue/facets";
import type { ChartColumns, PickChart, PickKey, RangeChart, YearOf } from "./charts";
import { PICK_KEYS, YEARS_OF } from "./charts";
import type { ChartSelection, Span } from "./selection";

/** The library as the charts count it, with nothing chosen. */
export interface ChartLibrary {
    columns: ChartColumns;
    /** 1 for each hidden row (see `markRows`). */
    hidden: Uint8Array;
    /** Works that the charts count: all but the hidden ones. */
    visible: number;
    /** By bin: the works in it. */
    length: Uint32Array;
    years: Readonly<Record<YearOf, Uint32Array>>;
    picks: Readonly<Record<PickKey, Uint32Array>>;
}

/** By bin: the works that pass every other chart's choice. */
export interface Recount {
    /** Works that pass every chart's choice. */
    matched: number;
    length: Uint32Array;
    year: Uint32Array;
    picks: Readonly<Record<PickKey, Uint32Array>>;
}

/** Adds one to each bin of a chart that `row` falls in. */
type Add = (tally: Uint32Array, row: number) => void;

function addRange({ column }: RangeChart): Add {
    return (tally, row) => {
        const bin = column[row]!;
        tally[bin] = tally[bin]! + 1;
    };
}

function addPick({ rows: { offsets, values } }: PickChart): Add {
    return (tally, row) => {
        for (let cursor = offsets[row]!; cursor < offsets[row + 1]!; cursor++) {
            const bin = values[cursor]!;
            tally[bin] = tally[bin]! + 1;
        }
    };
}

function byPick<T>(of: (key: PickKey) => T): Record<PickKey, T> {
    return Object.fromEntries(PICK_KEYS.map((key) => [key, of(key)])) as Record<PickKey, T>;
}

export function countLibrary(columns: ChartColumns, hidden: Uint8Array): ChartLibrary {
    const counted: { tally: Uint32Array; add: Add }[] = [];
    const tallyOf = (bins: number, add: Add) => {
        const tally = new Uint32Array(bins);
        counted.push({ tally, add });
        return tally;
    };
    const length = tallyOf(columns.length.bins, addRange(columns.length));
    const years = Object.fromEntries(
        YEARS_OF.map((yearOf) => [yearOf, tallyOf(columns.years[yearOf].bins, addRange(columns.years[yearOf]))]),
    ) as Record<YearOf, Uint32Array>;
    const picks = byPick((key) => tallyOf(columns.picks[key].bins.length, addPick(columns.picks[key])));
    let visible = 0;
    for (let row = 0; row < hidden.length; row++) {
        if (hidden[row] === 1) continue;
        visible++;
        for (const { tally, add } of counted) add(tally, row);
    }
    return { columns, hidden, visible, length, years, picks };
}

interface Counted {
    matching: Uint32Array;
    add: Add;
    /** `null` without a choice. */
    passes: ((row: number) => boolean) | null;
}

function rangeCounted(chart: RangeChart, span: Span | null): Counted {
    const { column } = chart;
    const first = span ? span.first - chart.from : 0;
    const last = span ? span.last - chart.from : 0;
    return {
        matching: new Uint32Array(chart.bins),
        add: addRange(chart),
        passes: span
            ? (row) => {
                  const bin = column[row]!;
                  return bin >= first && bin <= last;
              }
            : null,
    };
}

/** By facet value: 1 for each chosen one. `null` when none of the keys is a value of the facet: like the catalogue,
 * the chart then has no choice. */
function chosenValues(facet: Facet, keys: ReadonlySet<string>): Uint8Array | null {
    const chosen = new Uint8Array(facet.values.length);
    let any = false;
    for (const key of keys) {
        const value = facet.index.get(key);
        if (value === undefined) continue;
        chosen[value] = 1;
        any = true;
    }
    return any ? chosen : null;
}

function pickCounted(chart: PickChart, keys: ReadonlySet<string>): Counted {
    const held = chart.facet.rows;
    const chosen = chosenValues(chart.facet, keys);
    return {
        matching: new Uint32Array(chart.bins.length),
        add: addPick(chart),
        passes: chosen
            ? (row) => {
                  for (let cursor = held.offsets[row]!; cursor < held.offsets[row + 1]!; cursor++) {
                      if (chosen[held.values[cursor]!] === 1) return true;
                  }
                  return false;
              }
            : null,
    };
}

export function recount({ columns, hidden }: ChartLibrary, selection: ChartSelection): Recount {
    const length = rangeCounted(columns.length, selection.length);
    const year = rangeCounted(columns.years[selection.yearOf], selection.year);
    const picks = byPick((key) => pickCounted(columns.picks[key], selection.picked[key]));
    const charts = [length, year, ...Object.values(picks)];
    const filters = charts.flatMap((chart) => (chart.passes ? [{ chart, passes: chart.passes }] : []));
    let matched = 0;
    for (let row = 0; row < hidden.length; row++) {
        if (hidden[row] === 1) continue;
        let failed: Counted | null = null;
        let failures = 0;
        for (const { chart, passes } of filters) {
            if (passes(row)) continue;
            failed = chart;
            if (++failures > 1) break;
        }
        if (failures === 0) {
            matched++;
            for (const chart of charts) chart.add(chart.matching, row);
        } else if (failures === 1) {
            // Fails only this chart's choice: choosing one of its other bars would bring it in.
            failed!.add(failed!.matching, row);
        }
    }
    return {
        matched,
        length: length.matching,
        year: year.matching,
        picks: byPick((key) => picks[key].matching),
    };
}
