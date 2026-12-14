// Shared synthetic payload for tests. Lives outside the .test files so
// importing it does not re-register another file's test suites.

import type { LibraryIndex } from "@rawr/types/LibraryIndex";
import type { SeriesRef } from "@rawr/types/SeriesRef";
import type { SummaryBucket } from "@rawr/types/SummaryBucket";
import type { VersionPoint } from "@rawr/types/VersionPoint";
import { SUMMARY_BUCKETS } from "./library";

/** The summary buckets of these works, as the server sends them. A bucket's hash is its contents. */
export function summaryBucketsOf(works: readonly { id: number; summary: string | null }[]): SummaryBucket[] {
    return Array.from({ length: SUMMARY_BUCKETS }, (_, bucket) => {
        const held = works
            .filter((work) => work.id % SUMMARY_BUCKETS === bucket && work.summary !== null)
            .sort((a, b) => a.id - b.id);
        const ids = held.map((work) => work.id);
        const summaries = held.map((work) => work.summary!);
        return { bucket, hash: JSON.stringify([ids, summaries]), ids, summaries };
    });
}

/** The summaries of `syntheticIndex`. */
export const SYNTHETIC_SUMMARIES: readonly { id: number; summary: string | null }[] = [
    { id: 100, summary: "A summary" },
    { id: 200, summary: null },
    { id: 300, summary: "Another" },
    { id: 400, summary: null },
];

/** A small but structurally complete payload. */
export function syntheticIndex(): LibraryIndex {
    return {
        format: 5,
        snapshot: "abc123",
        generated_at: 1_800_000_000,
        target: "local",
        count: 4,
        enums: {
            ratings: [
                { code: 0, short: "G", label: "General Audiences" },
                { code: 1, short: "T", label: "Teen And Up Audiences" },
                { code: 2, short: "M", label: "Mature" },
                { code: 3, short: "E", label: "Explicit" },
                { code: 4, short: "N", label: "Not Rated" },
                { code: 5, short: "?", label: "Unknown" },
            ],
            warnings: [
                { code: 1, short: "none", label: "No Archive Warnings Apply" },
                { code: 2, short: "chose-not-to-warn", label: "Creator Chose Not To Use Archive Warnings" },
                { code: 4, short: "violence", label: "Graphic Depictions Of Violence" },
                { code: 8, short: "death", label: "Major Character Death" },
            ],
            tag_kinds: [
                { code: 0, short: "relationship", label: "Relationship" },
                { code: 1, short: "character", label: "Character" },
                { code: 2, short: "freeform", label: "Freeform" },
            ],
        },
        dict: {
            authors: [
                { u: "alpha", p: null },
                { u: "beta", p: "bee" },
            ],
            fandoms: ["Fandom One", "Fandom Two"],
            languages: [
                { name: "English", iso: "en" },
                { name: "Deutsch", iso: "de" },
            ],
            series: [{ id: 7, name: "The Series" }],
            tags: ["Fluff", "Angst", "Coffee", "Alice/Bob", "Alice", "Bob", "Coffee: Black"],
            tag_kinds: [2, 2, 2, 0, 1, 1, 2],
        },
        works: {
            id: [100, 200, 300, 400],
            hash: ["00000064", "000000c8", "0000012c", "00000190"],
            title: ["Beta Work", "alpha work", "Charlie Work", "10 Things"],
            authors: [[0], [1], [0, 1], []],
            fandoms: [[0], [1], [0, 1], [0]],
            series: [[{ i: 0, pos: 1 }], [], [], []],
            tags: [[0, 1], [2], [], [0]],
            language: [0, 1, 0, 0],
            rating: [0, 3, 0, 5],
            warnings: [1, 0, 1, 0],
            words: [1000, 50_000, 200, 7_000],
            chapters: [1, 10, 2, 3],
            chapters_total: [1, -1, 2, 5],
            complete: [1, 0, 1, 0],
            published: [18_000, 18_100, 18_200, 18_300],
            updated: [18_050, 19_000, 18_200, 18_400],
            added: [1_700_000_000, 1_700_000_100, 1_700_000_200, 1_700_000_300],
            versions: [1, 2, 1, 1],
            bytes: [10_000, 500_000, 2_000, 70_000],
            notice: [0, 1, 0, 0],
            history: [
                [],
                [
                    { updated: 18_500, chapters: 8 },
                    { updated: 18_800, chapters: 9 },
                ],
                [],
                [],
            ],
        },
        summaries: summaryBucketsOf(SYNTHETIC_SUMMARIES).map((bucket) => bucket.hash),
        storage: { content_size: 4_000_000, file_size: 1_000_000 },
    };
}

/** One work of `indexWith`; whatever is left out takes a plain default. */
export interface SyntheticWork {
    id?: number;
    title?: string;
    /** Indices into the dictionaries of `syntheticIndex`. */
    authors?: number[];
    fandoms?: number[];
    series?: SeriesRef[];
    tags?: number[];
    language?: number;
    rating?: number;
    warnings?: number;
    words?: number;
    chapters?: number;
    complete?: boolean;
    summary?: string | null;
    /** Days since the Unix epoch. */
    published?: number;
    updated?: number;
    /** Unix seconds. */
    added?: number;
    versions?: number;
    notice?: boolean;
    history?: VersionPoint[];
}

const syntheticId = (work: SyntheticWork, row: number) => work.id ?? 900_000_000 + row;

/** A payload with the dictionaries of `syntheticIndex` and these works, in this (most recently added first) order. */
export function indexWith(works: readonly SyntheticWork[]): LibraryIndex {
    const base = syntheticIndex();
    const column = <T>(pick: (work: SyntheticWork, row: number) => T) => works.map(pick);
    return {
        ...base,
        count: works.length,
        works: {
            id: column(syntheticId),
            hash: column((_, row) => row.toString(16).padStart(8, "0")),
            title: column((work, row) => work.title ?? `Work ${row}`),
            authors: column((work) => work.authors ?? [0]),
            fandoms: column((work) => work.fandoms ?? [0]),
            series: column((work) => work.series ?? []),
            tags: column((work) => work.tags ?? []),
            language: column((work) => work.language ?? 0),
            rating: column((work) => work.rating ?? 0),
            warnings: column((work) => work.warnings ?? 1),
            words: column((work) => work.words ?? 5_000),
            chapters: column((work) => work.chapters ?? 1),
            chapters_total: column((work) => (work.complete === false ? -1 : (work.chapters ?? 1))),
            complete: column((work) => (work.complete === false ? 0 : 1)),
            published: column((work) => work.published ?? 19_000),
            updated: column((work) => work.updated ?? work.published ?? 19_000),
            added: column((work, row) => work.added ?? 1_800_000_000 - row * 3_600),
            versions: column((work) => work.versions ?? 1),
            bytes: column((work) => (work.words ?? 5_000) * 6),
            notice: column((work) => (work.notice ? 1 : 0)),
            history: column((work) => work.history ?? []),
        },
        summaries: summaryBucketsOf(syntheticSummaries(works)).map((bucket) => bucket.hash),
        storage: { content_size: 0, file_size: 0 },
    };
}

/** The ID and summary of each of `indexWith`'s works. */
export function syntheticSummaries(works: readonly SyntheticWork[]): { id: number; summary: string | null }[] {
    return works.map((work, row) => ({ id: syntheticId(work, row), summary: work.summary ?? null }));
}
