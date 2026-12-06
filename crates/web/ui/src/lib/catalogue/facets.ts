// The facets of the catalogue: for each, its values and the values each
// work holds. The parts that depend only on the library are built apart
// from those that depend on the read log and today, so that a new read
// does not rebuild the tag facets.

import type { Day } from "../days";
import type { Csr, Library } from "../library/library";
import { ratingWord, shortFandom } from "../wording";
import type { WorkStates } from "./work-states";

/** In display order. */
export const FACET_KEYS = [
    "fandom",
    "length",
    "status",
    "read",
    "rating",
    "updated",
    "published",
    "added",
    "warning",
    "language",
    "relationship",
    "character",
    "freeform",
    "archive",
    "versions",
] as const;
export type FacetKey = (typeof FACET_KEYS)[number];

/** The facets that also take a range: words, or days. */
export const RANGE_KINDS = { length: "words", updated: "days", published: "days", added: "days" } as const;
export type RangeFacetKey = keyof typeof RANGE_KINDS;
export type RangeKind = (typeof RANGE_KINDS)[RangeFacetKey];

export interface FacetValue {
    /** Stable across libraries: the address carries it. */
    key: string;
    label: string;
    /** The full name, where the label shortens it. */
    title?: string;
}

export interface Facet {
    key: FacetKey;
    label: string;
    /** `any`: a work matches when it holds one included value. `all`: when it holds every one. */
    mode: "any" | "all";
    values: readonly FacetValue[];
    /** Value key → index into `values`. */
    index: ReadonlyMap<string, number>;
    /** The indices into `values` that each row holds. */
    rows: Csr;
    /** The column that the facet's range filters, by row. */
    range: { kind: RangeKind; column: ArrayLike<number> } | null;
}

type StateFacetKey = "status" | "read" | "updated" | "archive";
export type LibraryFacets = Readonly<Record<Exclude<FacetKey, StateFacetKey>, Facet>>;

const NO_VALUE = -1;

export function isRangeKey(key: FacetKey): key is RangeFacetKey {
    return key in RANGE_KINDS;
}

function facet(
    key: FacetKey,
    label: string,
    values: readonly FacetValue[],
    rows: Csr,
    options: { mode?: Facet["mode"]; range?: ArrayLike<number> } = {},
): Facet {
    return {
        key,
        label,
        mode: options.mode ?? "any",
        values,
        index: new Map(values.map((value, i) => [value.key, i])),
        rows,
        range: options.range && isRangeKey(key) ? { kind: RANGE_KINDS[key], column: options.range } : null,
    };
}

/** The values that `valuesAt` adds for each row, as compressed sparse rows. */
export function csrOf(count: number, valuesAt: (row: number, add: (value: number) => void) => void): Csr {
    const offsets = new Uint32Array(count + 1);
    const values: number[] = [];
    const add = (value: number) => values.push(value);
    for (let row = 0; row < count; row++) {
        valuesAt(row, add);
        offsets[row + 1] = values.length;
    }
    return { offsets, values: Uint32Array.from(values) };
}

/** One value per row, or none where `valueAt` gives `NO_VALUE`. */
function single(count: number, valueAt: (row: number) => number): Csr {
    return csrOf(count, (row, add) => {
        const value = valueAt(row);
        if (value !== NO_VALUE) add(value);
    });
}

const LENGTHS: readonly FacetValue[] = [
    { key: "under-1k", label: "< 1k words" },
    { key: "1k-10k", label: "1k–10k words" },
    { key: "10k-50k", label: "10k–50k words" },
    { key: "50k-100k", label: "50k–100k words" },
    { key: "100k-plus", label: "100k+ words" },
];

/** Where each length value starts, in words. The last runs on without an end. */
export const LENGTH_STARTS: readonly number[] = [0, 1_000, 10_000, 50_000, 100_000];

/** The bin that `value` falls in, of bins that start at `starts`, lowest first. */
export function binOf(starts: readonly number[], value: number): number {
    let bin = 0;
    while (bin + 1 < starts.length && value >= starts[bin + 1]!) bin++;
    return bin;
}

const VERSIONS: readonly FacetValue[] = [
    { key: "1", label: "1 version" },
    { key: "2", label: "2 versions" },
    { key: "3", label: "3 versions" },
    { key: "4", label: "4 or more" },
];

/** `addedDays`: the day each row's newest version landed. */
export function buildLibraryFacets(library: Library, addedDays: Int32Array): LibraryFacets {
    const { count, enums, dict } = library;
    const emptyRows = { offsets: new Uint32Array(count + 1), values: new Uint32Array(0) };

    const ratingValue = new Map(enums.ratings.map((rating, i) => [rating.code, i]));

    // Each tag belongs to the facet of its kind, at its index there.
    const tagFacets = ["relationship", "character", "freeform"] as const;
    const tagValues = tagFacets.map((): FacetValue[] => []);
    const tagFacet = new Int8Array(dict.tags.length).fill(NO_VALUE);
    const tagValue = new Uint32Array(dict.tags.length);
    const kindFacet = new Map(
        enums.tag_kinds.map((kind) => [kind.code, (tagFacets as readonly string[]).indexOf(kind.short)]),
    );
    dict.tags.forEach((name, tag) => {
        const which = kindFacet.get(dict.tagKinds[tag]!) ?? NO_VALUE;
        if (which === NO_VALUE) return;
        tagFacet[tag] = which;
        tagValue[tag] = tagValues[which]!.push({ key: name, label: name }) - 1;
    });
    const tagRows = tagFacets.map((_, which) =>
        csrOf(count, (row, add) => {
            for (let cursor = library.tags.offsets[row]!; cursor < library.tags.offsets[row + 1]!; cursor++) {
                const tag = library.tags.values[cursor]!;
                if (tagFacet[tag] === which) add(tagValue[tag]!);
            }
        }),
    );

    return {
        fandom: facet(
            "fandom",
            "Fandom",
            dict.fandoms.map((name) => ({ key: name, label: shortFandom(name), title: name })),
            library.fandoms,
        ),
        length: facet(
            "length",
            "Length",
            LENGTHS,
            single(count, (row) => binOf(LENGTH_STARTS, library.words[row]!)),
            { range: library.words },
        ),
        rating: facet(
            "rating",
            "Rating",
            enums.ratings.map((rating) => ({ key: rating.short, label: ratingWord(rating), title: rating.label })),
            single(count, (row) => ratingValue.get(library.rating[row]!) ?? NO_VALUE),
        ),
        published: facet("published", "Published", [], emptyRows, { range: library.published }),
        added: facet("added", "Added to rawr", [], emptyRows, { range: addedDays }),
        warning: facet(
            "warning",
            "Warnings",
            enums.warnings.map((warning) => ({ key: warning.short, label: warning.label })),
            csrOf(count, (row, add) => {
                const mask = library.warnings[row]!;
                enums.warnings.forEach((warning, i) => {
                    if (mask & warning.code) add(i);
                });
            }),
        ),
        language: facet(
            "language",
            "Language",
            dict.languages.map((language) => ({ key: language.name, label: language.name })),
            single(count, (row) => library.language[row]!),
        ),
        relationship: facet("relationship", "Relationships", tagValues[0]!, tagRows[0]!, { mode: "all" }),
        character: facet("character", "Characters", tagValues[1]!, tagRows[1]!, { mode: "all" }),
        freeform: facet("freeform", "Freeforms", tagValues[2]!, tagRows[2]!, { mode: "all" }),
        versions: facet(
            "versions",
            "Versions held",
            VERSIONS,
            single(count, (row) => Math.min(4, Math.max(1, library.versions[row]!)) - 1),
        ),
    };
}

const RECENT_DAYS = 30;

/** Days before today at which each "last update" bucket starts. */
const UPDATED_SINCE = [RECENT_DAYS, 365, 730, 1826] as const;

export function buildStateFacets(
    library: Library,
    addedDays: Int32Array,
    states: WorkStates,
    today: Day,
): Readonly<Record<StateFacetKey, Facet>> {
    const { count } = library;
    const recentFrom = today - RECENT_DAYS;
    return {
        status: facet(
            "status",
            "Status",
            [
                { key: "complete", label: "Complete" },
                { key: "progress", label: "In progress" },
                {
                    key: "stale",
                    label: "Stale work in progress",
                    title: "Not complete, and no update on AO3 for two years or more",
                },
            ],
            single(count, (row) => states.status[row]!),
        ),
        read: facet(
            "read",
            "Read state",
            [
                { key: "unread", label: "Unread" },
                { key: "read", label: "Read" },
                { key: "updated", label: "Updated since read", title: "A newer version landed after your last read" },
            ],
            single(count, (row) => states.read[row]!),
        ),
        updated: facet(
            "updated",
            "Last update",
            [
                { key: "30d", label: "In the last 30 days" },
                { key: "year", label: "1 to 12 months ago" },
                { key: "2y", label: "1 to 2 years ago" },
                { key: "5y", label: "2 to 5 years ago" },
                { key: "old", label: "5 years ago or more" },
            ],
            single(count, (row) => {
                const bucket = UPDATED_SINCE.findIndex((days) => library.updated[row]! >= today - days);
                return bucket === NO_VALUE ? UPDATED_SINCE.length : bucket;
            }),
            { range: library.updated },
        ),
        archive: facet(
            "archive",
            "Archive",
            [
                { key: "notice", label: "Possible deletion notice" },
                { key: "versions", label: "Three versions or more" },
                { key: "recent", label: "Added in the last 30 days" },
                { key: "changed", label: "New version in the last 30 days" },
                {
                    key: "likely",
                    label: "Likely updated since archived",
                    title: "An estimate from the work’s own dates: its next chapter was due after your copy, by its average gap between chapters",
                },
            ],
            csrOf(count, (row, add) => {
                if (library.notice[row] === 1) add(0);
                if (library.versions[row]! >= 3) add(1);
                if (addedDays[row]! >= recentFrom) {
                    add(2);
                    if (library.versions[row]! > 1) add(3);
                }
                if (states.cadence.get(row)?.likely) add(4);
            }),
        ),
    };
}
