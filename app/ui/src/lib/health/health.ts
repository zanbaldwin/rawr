// The archive's health, from the index alone. It counts every work, hidden
// ones too. Each figure carries the catalogue state that shows its works,
// hidden ones included, so that every bar and row opens the catalogue
// through the address on the works it counts.

import { staleBefore } from "../catalogue/cadence";
import type { Catalogue } from "../catalogue/catalogue";
import type { FacetKey, FacetValue } from "../catalogue/facets";
import type { Preset } from "../catalogue/presets";
import { PRESETS, togglePreset } from "../catalogue/presets";
import type { CatalogueState, Sort } from "../catalogue/query";
import { countMatches, DEFAULT_STATE, setChoice } from "../catalogue/query";
import { READ_STATES, STATUSES } from "../catalogue/work-states";
import type { Day } from "../days";
import { yearBinOf, yearBinRange } from "../stats/years";

/** A count, and the catalogue state that shows the works it counts. */
export interface Tally {
    count: number;
    state: CatalogueState;
}

export interface Totals {
    works: number;
    read: number;
    versions: number;
    /** Of the best versions. */
    words: number;
    fandoms: number;
    authors: number;
}

export const WATCH_KEYS = ["likely", "recent"] as const;
/** `likely`: an estimate. `recent`: updated on AO3 lately, by the copy's own date. */
export type WatchKey = (typeof WATCH_KEYS)[number];

interface StaleYear extends Tally {
    year: number;
}

interface VersionsBar extends Tally {
    value: FacetValue;
}

export const FANDOM_MEASURES = ["works", "words", "chapters", "tags", "storage"] as const;
/** What a fandom row adds up, over the works whose first fandom it is. `chapters`, `words` and `storage` (the
 * decompressed bytes) are of the best versions. `tags` counts the different tags. */
export type FandomMeasure = (typeof FANDOM_MEASURES)[number];

interface FandomRow {
    /** One fandom, or the many that share the last row. */
    fandoms: readonly string[];
    amount: number;
    state: CatalogueState;
}

export interface Health {
    totals: Totals;
    notices: {
        /** The quick view of every possible notice. */
        all: Tally;
        /** The rows of the newest. */
        newest: readonly number[];
    };
    watch: Readonly<Record<WatchKey, Tally>>;
    churn: {
        bars: readonly VersionsBar[];
        /** Works with more than one version. */
        several: number;
    };
    stale: {
        /** The quick view of every stale work in progress. */
        all: Tally;
        /** No update since this day. */
        since: Day;
        /** From the year of the oldest last update to the last year a stale work can have. */
        years: readonly StaleYear[];
    };
    /** By measure: the largest fandoms, then one row for the rest. */
    byFandom: Readonly<Record<FandomMeasure, readonly FandomRow[]>>;
}

const NEWEST_NOTICES = 6;
const FANDOM_ROWS = 9;

/** The whole archive: every state that Health gives shows hidden works too, as Health counts them. */
const ARCHIVE: CatalogueState = { ...DEFAULT_STATE, showHidden: true };

function including(key: FacetKey, values: readonly string[], sort: Sort): CatalogueState {
    const state = values.reduce((next, value) => setChoice(next, key, value, "include"), ARCHIVE);
    return { ...state, sort };
}

function presetState(key: Preset["key"]): CatalogueState {
    return togglePreset(ARCHIVE, PRESETS.find((preset) => preset.key === key)!);
}

export function buildHealth(catalogue: Catalogue): Health {
    const { library, states, facets } = catalogue;
    const { count } = library;
    // The states show hidden works: no row needs marking.
    const unmarked = new Uint8Array(count);
    const tally = (state: CatalogueState): Tally => ({ count: countMatches(catalogue, state, unmarked), state });

    let read = 0;
    let versions = 0;
    let words = 0;
    let several = 0;
    for (let row = 0; row < count; row++) {
        if (READ_STATES[states.read[row]!] !== "unread") read++;
        versions += library.versions[row]!;
        words += library.words[row]!;
        if (library.versions[row]! > 1) several++;
    }

    const newest: number[] = [];
    for (const row of library.perm.recent) {
        if (newest.length === NEWEST_NOTICES) break;
        if (library.notice[row] === 1) newest.push(row);
    }

    const versionsFacet = facets.versions;
    const perVersions = new Uint32Array(versionsFacet.values.length);
    for (const value of versionsFacet.rows.values) perVersions[value] = perVersions[value]! + 1;

    return {
        totals: {
            works: count,
            read,
            versions,
            words,
            fandoms: library.dict.fandoms.length,
            authors: library.dict.authors.length,
        },
        notices: { all: tally(presetState("notice")), newest },
        watch: {
            likely: tally(presetState("likely")),
            recent: tally(presetState("recent")),
        },
        churn: {
            bars: versionsFacet.values.map((value, index) => ({
                value,
                count: perVersions[index]!,
                state: including("versions", [value.key], "added"),
            })),
            several,
        },
        stale: { all: tally(presetState("stale")), ...staleYearsOf(catalogue) },
        byFandom: byFandomOf(catalogue),
    };
}

function staleYearsOf({ library, states, today }: Catalogue): Omit<Health["stale"], "all"> {
    const since = staleBefore(today);
    const staleYears: number[] = [];
    for (let row = 0; row < library.count; row++) {
        if (STATUSES[states.status[row]!] === "stale") staleYears.push(yearBinOf(library.updated[row]!));
    }
    if (staleYears.length === 0) return { since, years: [] };
    const from = staleYears.reduce((a, b) => Math.min(a, b));
    const perYear = new Uint32Array(yearBinOf(since) - from + 1);
    for (const year of staleYears) perYear[year - from] = perYear[year - from]! + 1;
    return {
        since,
        years: Array.from(perYear, (stale, index) => {
            const year = from + index;
            return {
                year,
                count: stale,
                state: {
                    ...including("status", ["stale"], "updated-old"),
                    ranges: { updated: yearBinRange(year, year) },
                },
            };
        }),
    };
}

/** Each work counts under its first fandom only, so that the rows of a sum add up to the archive's total. */
function byFandomOf({ library }: Catalogue): Health["byFandom"] {
    const fandoms = library.dict.fandoms.length;
    const tagCount = library.dict.tags.length;
    const firstFandom = new Int32Array(library.count).fill(-1);
    const works = new Float64Array(fandoms);
    const words = new Float64Array(fandoms);
    const chapters = new Float64Array(fandoms);
    const bytes = new Float64Array(fandoms);
    const tags = new Float64Array(fandoms);
    // A (fandom, tag) pair counts once.
    const pairs = new Set<number>();
    for (let row = 0; row < library.count; row++) {
        if (library.fandoms.offsets[row] === library.fandoms.offsets[row + 1]) continue;
        const fandom = library.fandoms.values[library.fandoms.offsets[row]!]!;
        firstFandom[row] = fandom;
        works[fandom] = works[fandom]! + 1;
        words[fandom] = words[fandom]! + library.words[row]!;
        chapters[fandom] = chapters[fandom]! + library.chapters[row]!;
        bytes[fandom] = bytes[fandom]! + library.bytes[row]!;
        for (let cursor = library.tags.offsets[row]!; cursor < library.tags.offsets[row + 1]!; cursor++) {
            const pair = fandom * tagCount + library.tags.values[cursor]!;
            if (pairs.has(pair)) continue;
            pairs.add(pair);
            tags[fandom] = tags[fandom]! + 1;
        }
    }
    const sum = (totals: Float64Array) => (rest: readonly number[]) =>
        rest.reduce((total, fandom) => total + totals[fandom]!, 0);
    /** The different tags of the works under any of the `rest`. */
    const tagsOf = (rest: readonly number[]) => {
        const inRest = new Uint8Array(fandoms);
        for (const fandom of rest) inRest[fandom] = 1;
        const seen = new Uint8Array(tagCount);
        let count = 0;
        for (let row = 0; row < library.count; row++) {
            if (firstFandom[row] === -1 || inRest[firstFandom[row]!] === 0) continue;
            for (let cursor = library.tags.offsets[row]!; cursor < library.tags.offsets[row + 1]!; cursor++) {
                const tag = library.tags.values[cursor]!;
                if (seen[tag] === 1) continue;
                seen[tag] = 1;
                count++;
            }
        }
        return count;
    };
    const rank = (totals: Float64Array, restAmount: (rest: readonly number[]) => number): FandomRow[] => {
        const row = (members: readonly number[], amount: number): FandomRow => {
            const names = members.map((fandom) => library.dict.fandoms[fandom]!);
            return { fandoms: names, amount, state: including("fandom", names, "added") };
        };
        const ranked = Array.from(totals.keys())
            .filter((fandom) => totals[fandom]! > 0)
            .sort((a, b) => totals[b]! - totals[a]!);
        const rows = ranked.slice(0, FANDOM_ROWS).map((fandom) => row([fandom], totals[fandom]!));
        const rest = ranked.slice(FANDOM_ROWS);
        if (rest.length > 0) rows.push(row(rest, restAmount(rest)));
        return rows;
    };
    return {
        works: rank(works, sum(works)),
        words: rank(words, sum(words)),
        chapters: rank(chapters, sum(chapters)),
        tags: rank(tags, tagsOf),
        storage: rank(bytes, sum(bytes)),
    };
}
