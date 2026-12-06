// The library charts of the Stats page: the bins of each chart, and the bins
// that each work falls in. Built once per catalogue, so that a choice in a
// chart only recounts.

import type { Catalogue } from "../catalogue/catalogue";
import type { Facet, FacetKey, FacetValue } from "../catalogue/facets";
import { binOf, csrOf } from "../catalogue/facets";
import { yearOf } from "../days";
import type { Csr } from "../library/library";
import { plural } from "../wording";

/** Where each length bin starts, in words: a log scale. The last bin runs on without an end. */
export const LENGTH_BINS: readonly number[] = [0, 500, 1_000, 2_000, 5_000, 10_000, 20_000, 50_000, 100_000, 200_000];

export const YEARS_OF = ["published", "added"] as const;
/** The date that the year chart counts: the work's own publication, or the day it landed in rawr. */
export type YearOf = (typeof YEARS_OF)[number];

export const PICK_KEYS = ["rating", "fandom", "status", "read"] as const satisfies readonly FacetKey[];
/** The charts whose bins stand for facet values, chosen one by one. */
export type PickKey = (typeof PICK_KEYS)[number];

/** Bins in a row, one for each work: bin `b` holds the works whose value is `from + b`. */
export interface RangeChart {
    from: number;
    bins: number;
    /** By row: its bin. */
    column: Uint16Array;
}

/** One bin of a pick chart, and the facet values that it stands for. */
export interface PickBin {
    label: string;
    /** The full name. */
    title: string;
    keys: readonly string[];
}

export interface PickChart {
    /** The catalogue's facet: a choice filters through its values, as the catalogue does. */
    facet: Facet;
    bins: readonly PickBin[];
    /** By row: the bins it falls in. */
    rows: Csr;
}

export interface ChartColumns {
    /** Bin `b` holds the works from `LENGTH_BINS[b]` words up to the next bin's start. */
    length: RangeChart;
    /** Bin `b` holds the works of the year `from + b`. */
    years: Readonly<Record<YearOf, RangeChart>>;
    picks: Readonly<Record<PickKey, PickChart>>;
}

/** The fandoms with a bin of their own, largest first. The rest share one more bin. */
const TOP_FANDOMS = 20;

function yearChart(days: ArrayLike<number>): RangeChart {
    const years = Uint16Array.from(days, yearOf);
    if (years.length === 0) return { from: 0, bins: 0, column: years };
    const from = years.reduce((a, b) => Math.min(a, b));
    const to = years.reduce((a, b) => Math.max(a, b));
    return { from, bins: to - from + 1, column: years.map((year) => year - from) };
}

function pickBin({ key, label, title }: FacetValue): PickBin {
    return { label, title: title ?? label, keys: [key] };
}

function valueChart(facet: Facet): PickChart {
    return { facet, bins: facet.values.map(pickBin), rows: facet.rows };
}

/** The largest fandoms by their works, a crossover counting in each, then one bin for the others. */
function fandomChart(facet: Facet, count: number): PickChart {
    const { offsets, values } = facet.rows;
    const works = new Uint32Array(facet.values.length);
    for (const fandom of values) works[fandom] = works[fandom]! + 1;
    const ranked = Array.from(works.keys())
        .filter((fandom) => works[fandom]! > 0)
        .sort((a, b) => works[b]! - works[a]!);
    const top = ranked.length > TOP_FANDOMS ? ranked.slice(0, TOP_FANDOMS) : ranked;
    const others = ranked.slice(top.length);
    const bins = top.map((fandom) => pickBin(facet.values[fandom]!));
    if (others.length > 0) {
        bins.push({
            label: "Other",
            title: `Other: ${plural(others.length, "fandom")}`,
            keys: others.map((fandom) => facet.values[fandom]!.key),
        });
    }
    const binOfFandom = new Uint32Array(facet.values.length).fill(top.length);
    top.forEach((fandom, bin) => {
        binOfFandom[fandom] = bin;
    });
    // A work with two of the other fandoms counts once in their bin.
    const lastRow = new Int32Array(bins.length).fill(-1);
    const rows = csrOf(count, (row, add) => {
        for (let cursor = offsets[row]!; cursor < offsets[row + 1]!; cursor++) {
            const bin = binOfFandom[values[cursor]!]!;
            if (lastRow[bin] === row) continue;
            lastRow[bin] = row;
            add(bin);
        }
    });
    return { facet, bins, rows };
}

export function buildChartColumns({ library, addedDays, facets }: Catalogue): ChartColumns {
    return {
        length: {
            from: 0,
            bins: LENGTH_BINS.length,
            column: Uint16Array.from(library.words, (words) => binOf(LENGTH_BINS, words)),
        },
        years: { published: yearChart(library.published), added: yearChart(addedDays) },
        picks: {
            rating: valueChart(facets.rating),
            fandom: fandomChart(facets.fandom, library.count),
            status: valueChart(facets.status),
            read: valueChart(facets.read),
        },
    };
}
