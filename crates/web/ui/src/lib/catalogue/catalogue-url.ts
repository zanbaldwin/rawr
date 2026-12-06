// The catalogue state in the address. Values travel by key, never by
// index, and a hand-typed address never breaks the page: whatever does not
// parse, or names a facet or value the library does not have, is dropped.

import { dayToIso, parseDay } from "../days";
import { routeToHash } from "../route";
import type { Facet, FacetKey, RangeFacetKey, RangeKind } from "./facets";
import { FACET_KEYS, RANGE_KINDS } from "./facets";
import type { CatalogueState, Choice, Range } from "./query";
import { DEFAULT_STATE, PAGE_SIZES, rangeOf, SORTS } from "./query";

const RANGE_KEYS = Object.keys(RANGE_KINDS) as RangeFacetKey[];

function formatEnd(kind: RangeKind, end: number | undefined): string {
    if (end === undefined) return "";
    return kind === "days" ? dayToIso(end) : String(end);
}

/** Defaults are left out, so a clean view has a clean address. */
export function stateToParams(state: CatalogueState): URLSearchParams {
    const params = new URLSearchParams();
    if (state.text !== "") params.set("q", state.text);
    for (const key of FACET_KEYS) {
        for (const [value, choice] of state.choices[key] ?? []) {
            params.append(choice === "include" ? "inc" : "exc", `${key}:${value}`);
        }
    }
    for (const key of RANGE_KEYS) {
        const range = state.ranges[key];
        if (range)
            params.set(key, `${formatEnd(RANGE_KINDS[key], range.from)}..${formatEnd(RANGE_KINDS[key], range.to)}`);
    }
    if (state.sort !== DEFAULT_STATE.sort) params.set("sort", state.sort);
    if (state.page !== DEFAULT_STATE.page) params.set("page", String(state.page));
    if (state.pageSize !== DEFAULT_STATE.pageSize) params.set("per", String(state.pageSize));
    if (state.browseAll) params.set("all", "1");
    if (state.showHidden) params.set("hidden", "1");
    return params;
}

function isFacetKey(key: string): key is FacetKey {
    return (FACET_KEYS as readonly string[]).includes(key);
}

function parseEnd(kind: RangeKind, text: string): number | null {
    if (text === "") return null;
    if (kind === "days") return parseDay(text);
    const words = Number(text);
    return Number.isSafeInteger(words) && words >= 0 ? words : null;
}

function parseRange(kind: RangeKind, text: string | null): Range | null {
    if (text === null) return null;
    const split = text.indexOf("..");
    if (split < 0) return null;
    return rangeOf(parseEnd(kind, text.slice(0, split)), parseEnd(kind, text.slice(split + 2)));
}

/** `facets`: the catalogue's, which say which value keys exist. */
export function stateFromParams(params: URLSearchParams, facets: Readonly<Record<FacetKey, Facet>>): CatalogueState {
    // One map per facet for all its values: an address can carry hundreds of them.
    const choices: Partial<Record<FacetKey, Map<string, Choice>>> = {};
    for (const [name, text] of params) {
        if (name !== "inc" && name !== "exc") continue;
        const colon = text.indexOf(":");
        const key = text.slice(0, colon);
        const value = text.slice(colon + 1);
        if (colon < 0 || !isFacetKey(key) || !facets[key].index.has(value)) continue;
        const chosen = choices[key] ?? new Map<string, Choice>();
        chosen.set(value, name === "inc" ? "include" : "exclude");
        choices[key] = chosen;
    }
    const ranges: Partial<Record<RangeFacetKey, Range>> = {};
    for (const key of RANGE_KEYS) {
        const range = parseRange(RANGE_KINDS[key], params.get(key));
        if (range) ranges[key] = range;
    }
    const sort = SORTS.find((candidate) => candidate === params.get("sort"));
    const page = Number(params.get("page"));
    const pageSize = PAGE_SIZES.find((size) => String(size) === params.get("per"));
    return {
        text: params.get("q") ?? "",
        choices,
        ranges,
        sort: sort ?? DEFAULT_STATE.sort,
        page: Number.isSafeInteger(page) && page > 1 ? page : DEFAULT_STATE.page,
        pageSize: pageSize ?? DEFAULT_STATE.pageSize,
        browseAll: params.get("all") === "1",
        showHidden: params.get("hidden") === "1",
    };
}

/** The open entry: the work ID in `work=<id>`, or `null`. */
export function workFromParams(params: URLSearchParams): number | null {
    const id = Number(params.get("work"));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** The catalogue's address for a state and its open entry. */
export function catalogueHash(state: CatalogueState, work: number | null): string {
    const params = stateToParams(state);
    if (work !== null) params.set("work", String(work));
    return routeToHash({ name: "catalogue" }, params);
}
