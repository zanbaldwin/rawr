// The catalogue state and the query over it: one pass over every work
// gives the matches in order and the count of every facet value.

import { titlePermutation } from "../library/decode";
import type { Library } from "../library/library";
import { assertNever } from "../result";
import type { Catalogue } from "./catalogue";
import type { Facet, FacetKey, RangeFacetKey } from "./facets";
import { FACET_KEYS } from "./facets";
import type { SearchFields } from "./search";
import { narrows, search, searchTerms } from "./search";

export type Choice = "include" | "exclude";

export const SORTS = ["best", "added", "updated", "updated-old", "words", "words-short", "title"] as const;
/** `best` applies only while there are search words; without them, `added` does. */
export type Sort = (typeof SORTS)[number];

export const PAGE_SIZES = [25, 50] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/** Words, or days. The lower end is included, the upper end is not. */
export type Range = { from: number; to?: number } | { from?: number; to: number };

/** A range from its two ends, `null` for an open end; `null` when both are open. */
export function rangeOf(from: number | null, to: number | null): Range | null {
    if (from !== null) return to !== null ? { from, to } : { from };
    return to !== null ? { to } : null;
}

interface Separators {
    group: string;
    decimal: string;
}

const SEPARATORS = new Map<string, Separators>();

function separatorsOf(locale: string | undefined): Separators {
    const key = locale ?? "";
    const known = SEPARATORS.get(key);
    if (known) return known;
    const parts = new Intl.NumberFormat(locale).formatToParts(12_345.6);
    const separators = {
        group: parts.find((part) => part.type === "group")?.value ?? ",",
        decimal: parts.find((part) => part.type === "decimal")?.value ?? ".",
    };
    SEPARATORS.set(key, separators);
    return separators;
}

/** A word count as a person types it, in the locale's own grouping: "20000", "20,000", "20 000" or "20k" in English;
 * "20.000" or "1,5k" in German. */
export function parseWordCount(text: string, locale?: string): number | null {
    const { group, decimal } = separatorsOf(locale);
    const compact = text.replace(/\s/g, "").split(group).join("").split(decimal).join(".").toLowerCase();
    const thousands = compact.endsWith("k");
    const digits = thousands ? compact.slice(0, -1) : compact;
    const value = Number(digits);
    if (digits === "" || !Number.isFinite(value) || value < 0) return null;
    return Math.round(thousands ? value * 1_000 : value);
}

export interface CatalogueState {
    text: string;
    /** Per facet: value key → choice. A facet with no choice has no entry. */
    choices: Readonly<Partial<Record<FacetKey, ReadonlyMap<string, Choice>>>>;
    ranges: Readonly<Partial<Record<RangeFacetKey, Range>>>;
    sort: Sort;
    /** From 1. */
    page: number;
    pageSize: PageSize;
    /** Show the results with nothing chosen, instead of the landing view. */
    browseAll: boolean;
    showHidden: boolean;
}

export const DEFAULT_STATE: CatalogueState = {
    text: "",
    choices: {},
    ranges: {},
    sort: "best",
    page: 1,
    pageSize: 25,
    browseAll: false,
    showHidden: false,
};

function without<K extends string, V>(record: Readonly<Partial<Record<K, V>>>, key: K): Partial<Record<K, V>> {
    const copy = { ...record };
    delete copy[key];
    return copy;
}

/** New search words go back to page 1. Starting a search sorts by best match. */
export function setText(state: CatalogueState, text: string): CatalogueState {
    const starting = searchTerms(state.text).length === 0 && searchTerms(text).length > 0;
    return { ...state, text, page: 1, sort: starting ? "best" : state.sort };
}

/** Each change of the filters goes back to page 1. */
export function setChoice(state: CatalogueState, key: FacetKey, value: string, choice: Choice | null): CatalogueState {
    const next = new Map(state.choices[key]);
    if (choice === null) next.delete(value);
    else next.set(value, choice);
    const choices = next.size > 0 ? { ...state.choices, [key]: next } : without(state.choices, key);
    return { ...state, choices, page: 1 };
}

/** The same choice for many values of one facet, in one change: one copy of its choices however many values. */
export function setChoices(
    state: CatalogueState,
    key: FacetKey,
    values: Iterable<string>,
    choice: Choice,
): CatalogueState {
    const next = new Map(state.choices[key]);
    for (const value of values) next.set(value, choice);
    if (next.size === 0) return state;
    return { ...state, choices: { ...state.choices, [key]: next }, page: 1 };
}

/** A press on a value: one press includes it, one more lets it go. With `leaveOut`, the same for leaving it out. */
export function pressValue(state: CatalogueState, key: FacetKey, value: string, leaveOut: boolean): CatalogueState {
    const current = state.choices[key]?.get(value);
    const next = leaveOut ? (current === "exclude" ? null : "exclude") : current ? null : "include";
    return setChoice(state, key, value, next);
}

export function setRange(state: CatalogueState, key: RangeFacetKey, range: Range | null): CatalogueState {
    const ranges = range === null ? without(state.ranges, key) : { ...state.ranges, [key]: range };
    return { ...state, ranges, page: 1 };
}

/** Drops every choice and the range of one facet. */
export function clearFacet(state: CatalogueState, key: FacetKey): CatalogueState {
    const ranges = key in state.ranges ? without(state.ranges, key as RangeFacetKey) : state.ranges;
    return { ...state, choices: without(state.choices, key), ranges, page: 1 };
}

export function clearFilters(state: CatalogueState): CatalogueState {
    return { ...state, choices: {}, ranges: {}, page: 1 };
}

/** Drops the search words and every filter, and goes back to the landing view. */
export function clearAll(state: CatalogueState): CatalogueState {
    return { ...clearFilters(state), text: "", browseAll: false };
}

/** The choices and the range of one facet. */
export function filterCount(state: CatalogueState, key: FacetKey): number {
    return (state.choices[key]?.size ?? 0) + (key in state.ranges ? 1 : 0);
}

export function totalFilterCount(state: CatalogueState): number {
    return FACET_KEYS.reduce((total, key) => total + filterCount(state, key), 0);
}

function hasFilters(state: CatalogueState): boolean {
    return Object.keys(state.choices).length > 0 || Object.keys(state.ranges).length > 0;
}

/** No search words, no filter and not "browse all": the view shows the drawers. */
export function isLanding(state: CatalogueState): boolean {
    return !state.browseAll && !hasFilters(state) && searchTerms(state.text).length === 0;
}

const INCLUDE = 1;
const EXCLUDE = -1;

/** One facet with a choice or a range, resolved to value indices. */
interface Filter {
    facet: Facet;
    /** By value index: `INCLUDE`, `EXCLUDE` or 0. */
    selection: Int8Array;
    includes: number;
    from: number;
    to: number;
}

function filtersOf(catalogue: Catalogue, state: CatalogueState): Filter[] {
    const filters: Filter[] = [];
    for (const key of FACET_KEYS) {
        const facet = catalogue.facets[key];
        const selection = new Int8Array(facet.values.length);
        let includes = 0;
        let chosen = false;
        for (const [value, choice] of state.choices[key] ?? []) {
            const index = facet.index.get(value);
            if (index === undefined) continue;
            chosen = true;
            selection[index] = choice === "include" ? INCLUDE : EXCLUDE;
            if (choice === "include") includes++;
        }
        const range = facet.range ? state.ranges[key as RangeFacetKey] : undefined;
        if (!chosen && !range) continue;
        filters.push({ facet, selection, includes, from: range?.from ?? -Infinity, to: range?.to ?? Infinity });
    }
    return filters;
}

function passes(filter: Filter, row: number): boolean {
    const { facet, selection } = filter;
    if (facet.range) {
        const value = facet.range.column[row]!;
        if (value < filter.from || value >= filter.to) return false;
    }
    let included = 0;
    for (let cursor = facet.rows.offsets[row]!; cursor < facet.rows.offsets[row + 1]!; cursor++) {
        const choice = selection[facet.rows.values[cursor]!];
        if (choice === EXCLUDE) return false;
        if (choice === INCLUDE) included++;
    }
    return filter.includes === 0 || (facet.mode === "all" ? included === filter.includes : included > 0);
}

/** The rows in sort order, before any search score. */
function order(library: Library, sort: Sort): { rows: Uint32Array; reverse: boolean } {
    switch (sort) {
        case "best":
        case "added":
            return { rows: library.perm.recent, reverse: false };
        case "updated":
            return { rows: library.perm.updated, reverse: false };
        case "updated-old":
            return { rows: library.perm.updated, reverse: true };
        case "words":
            return { rows: library.perm.words, reverse: false };
        case "words-short":
            return { rows: library.perm.words, reverse: true };
        case "title":
            return { rows: titlePermutation(library), reverse: false };
        default:
            return assertNever(sort);
    }
}

/** The last search per library. A facet click keeps the search words, so it need not search again; a word typed on
 * searches only the works that matched before it. */
const lastSearch = new WeakMap<SearchFields, { terms: readonly string[]; scores: Uint32Array }>();

function scoresFor(fields: SearchFields, terms: readonly string[]): Uint32Array | null {
    if (terms.length === 0) return null;
    const last = lastSearch.get(fields);
    if (last && last.terms.join(" ") === terms.join(" ")) return last.scores;
    const scores = search(fields, terms, last && narrows(last.terms, terms) ? last.scores : null);
    lastSearch.set(fields, { terms, scores });
    return scores;
}

export interface QueryResult {
    /** The search words, for highlighting. */
    terms: readonly string[];
    /** Every matching row, in sort order. */
    rows: Uint32Array;
    /** The requested page, kept within `1..pages`. */
    page: number;
    pages: number;
    pageRows: Uint32Array;
    /** Per facet, by value index: how many works choosing that value would give with every other choice kept. */
    counts: Readonly<Record<FacetKey, Uint32Array>>;
    /** Hidden works that match, shown or not. */
    hiddenMatched: number;
}

/** `hidden`: 1 for each hidden row (see `markRows`). */
export function runQuery(catalogue: Catalogue, state: CatalogueState, hidden: Uint8Array): QueryResult {
    const { library, facets } = catalogue;
    const terms = searchTerms(state.text);
    const scores = scoresFor(catalogue.search, terms);
    const filters = filtersOf(catalogue, state);
    const counts = Object.fromEntries(
        FACET_KEYS.map((key) => [key, new Uint32Array(facets[key].values.length)]),
    ) as Record<FacetKey, Uint32Array>;
    const counted = FACET_KEYS.map((key) => facets[key]).filter((facet) => facet.values.length > 0);
    const count = (facet: Facet, row: number) => {
        const tally = counts[facet.key];
        for (let cursor = facet.rows.offsets[row]!; cursor < facet.rows.offsets[row + 1]!; cursor++) {
            const value = facet.rows.values[cursor]!;
            tally[value] = tally[value]! + 1;
        }
    };

    const sort = scores === null && state.sort === "best" ? "added" : state.sort;
    const walk = order(library, sort);
    const matched = new Uint32Array(library.count);
    let found = 0;
    let hiddenMatched = 0;
    for (let step = 0; step < library.count; step++) {
        const row = walk.rows[walk.reverse ? library.count - 1 - step : step]!;
        if (scores !== null && scores[row] === 0) continue;
        let failed: Filter | null = null;
        let failures = 0;
        for (const filter of filters) {
            if (passes(filter, row)) continue;
            failed = filter;
            if (++failures > 1) break;
        }
        const isHidden = hidden[row] === 1;
        if (failures === 0) {
            if (isHidden) hiddenMatched++;
            if (isHidden && !state.showHidden) continue;
            matched[found++] = row;
            for (const facet of counted) count(facet, row);
        } else if (failures === 1 && (state.showHidden || !isHidden)) {
            // Fails only this facet: choosing one of its own values would bring it in.
            count(failed!.facet, row);
        }
    }

    const rows = matched.slice(0, found);
    // The walk followed the added order, and the sort is stable, so equal scores stay newest first.
    if (scores !== null && sort === "best") rows.sort((a, b) => scores[b]! - scores[a]!);
    const pages = Math.max(1, Math.ceil(found / state.pageSize));
    const page = Math.min(Math.max(1, state.page), pages);
    const pageRows = rows.subarray((page - 1) * state.pageSize, page * state.pageSize);
    return { terms, rows, page, pages, pageRows, counts, hiddenMatched };
}

/** How many works match, with no order and no facet counts. */
export function countMatches(catalogue: Catalogue, state: CatalogueState, hidden: Uint8Array): number {
    const scores = scoresFor(catalogue.search, searchTerms(state.text));
    const filters = filtersOf(catalogue, state);
    let found = 0;
    for (let row = 0; row < catalogue.library.count; row++) {
        if (scores !== null && scores[row] === 0) continue;
        if (hidden[row] === 1 && !state.showHidden) continue;
        if (filters.every((filter) => passes(filter, row))) found++;
    }
    return found;
}

interface WaysOut {
    /** Works that would match without the search words; `null` with no search. */
    search: number | null;
    /** For each facet with a choice or a range: works that would match without it. */
    facets: readonly { key: FacetKey; count: number }[];
}

/** How many works dropping one part of the query would give: the "ways out" of a query with no results.
 * Hidden works count only while they are shown. */
export function waysOut(catalogue: Catalogue, state: CatalogueState, hidden: Uint8Array): WaysOut {
    const terms = searchTerms(state.text);
    const scores = scoresFor(catalogue.search, terms);
    const filters = filtersOf(catalogue, state);
    const withoutFilter = new Uint32Array(filters.length);
    let withoutSearch = 0;
    let matching = 0;
    for (let row = 0; row < catalogue.library.count; row++) {
        if (hidden[row] === 1 && !state.showHidden) continue;
        let failed = -1;
        let failures = 0;
        for (let index = 0; index < filters.length; index++) {
            if (passes(filters[index]!, row)) continue;
            failed = index;
            if (++failures > 1) break;
        }
        if (failures === 0) withoutSearch++;
        if (scores !== null && scores[row] === 0) continue;
        if (failures === 0) matching++;
        else if (failures === 1) withoutFilter[failed] = withoutFilter[failed]! + 1;
    }
    return {
        search: scores === null ? null : withoutSearch,
        facets: filters.map((filter, index) => ({ key: filter.facet.key, count: matching + withoutFilter[index]! })),
    };
}
