// One work as the page shows it: its row's columns, with the names from
// the dictionaries, and the slips that a card has room for.

import type { AuthorEntry } from "@rawr/types/AuthorEntry";
import type { CodeLabel } from "@rawr/types/CodeLabel";
import type { Day } from "../days";
import type { Csr } from "../library/library";
import type { Catalogue } from "./catalogue";
import { normalise } from "./search";
import type { WorkState } from "./work-states";
import { workState } from "./work-states";

const TAG_KINDS = ["relationship", "character", "freeform"] as const;
export type TagKind = (typeof TAG_KINDS)[number];

export interface Tag {
    name: string;
    kind: TagKind;
}

export interface SeriesPart {
    /** Index into the series dictionary. */
    series: number;
    name: string;
    position: number;
}

export interface Work {
    row: number;
    id: number;
    /** The short display ID of the best version. */
    hash: string;
    /** The content hash of the best version, which addresses its EPUB. */
    cid: string;
    title: string;
    authors: readonly AuthorEntry[];
    fandoms: readonly string[];
    series: readonly SeriesPart[];
    tags: readonly Tag[];
    /** `null` for a code that the index's table does not have. */
    rating: CodeLabel | null;
    warnings: readonly CodeLabel[];
    language: string;
    words: number;
    chapters: number;
    /** `null` while the author has not said. */
    chaptersTotal: number | null;
    complete: boolean;
    /** Sanitised XHTML. */
    summary: string | null;
    published: Day;
    updated: Day;
    /** Unix seconds. */
    added: number;
    versions: number;
    /** The decompressed size of the best version. */
    bytes: number;
    /** A newer version looks like a deletion notice. */
    notice: boolean;
    state: WorkState;
}

function valuesOf(csr: Csr, row: number): Uint32Array {
    return csr.values.subarray(csr.offsets[row]!, csr.offsets[row + 1]!);
}

/** The names of a work's tags of one kind, in the work's order. */
export function tagNames(work: Work, kind: TagKind): string[] {
    return work.tags.filter((tag) => tag.kind === kind).map((tag) => tag.name);
}

export function readWork(catalogue: Catalogue, row: number): Work {
    const { library } = catalogue;
    const { dict, enums } = library;
    const kindOf = new Map(enums.tag_kinds.map((kind) => [kind.code, kind.short]));
    const tags: Tag[] = [];
    for (const tag of valuesOf(library.tags, row)) {
        const kind = TAG_KINDS.find((candidate) => candidate === kindOf.get(dict.tagKinds[tag]!));
        if (kind) tags.push({ name: dict.tags[tag]!, kind });
    }
    const { offsets, series, positions } = library.series;
    const parts: SeriesPart[] = [];
    for (let cursor = offsets[row]!; cursor < offsets[row + 1]!; cursor++) {
        parts.push({ series: series[cursor]!, name: dict.series[series[cursor]!]!.name, position: positions[cursor]! });
    }
    const total = library.chaptersTotal[row]!;
    return {
        row,
        id: library.id[row]!,
        hash: library.hash[row]!,
        cid: library.cid[row]!,
        title: library.title[row]!,
        authors: Array.from(valuesOf(library.authors, row), (author) => dict.authors[author]!),
        fandoms: Array.from(valuesOf(library.fandoms, row), (fandom) => dict.fandoms[fandom]!),
        series: parts,
        tags,
        rating: enums.ratings.find((rating) => rating.code === library.rating[row]) ?? null,
        warnings: enums.warnings.filter((warning) => (library.warnings[row]! & warning.code) !== 0),
        language: dict.languages[library.language[row]!]!.name,
        words: library.words[row]!,
        chapters: library.chapters[row]!,
        chaptersTotal: total < 0 ? null : total,
        complete: library.complete[row] === 1,
        summary: library.summary[row] ?? null,
        published: library.published[row]!,
        updated: library.updated[row]!,
        added: library.added[row]!,
        versions: library.versions[row]!,
        bytes: library.bytes[row]!,
        notice: library.notice[row] === 1,
        state: workState(catalogue.states, row),
    };
}

/** The works of a series that the library holds, by their position in it. */
export function seriesMembers(catalogue: Catalogue, series: number): { position: number; row: number }[] {
    const { offsets, series: column, positions } = catalogue.library.series;
    const members: { position: number; row: number }[] = [];
    for (let row = 0; row < catalogue.library.count; row++) {
        for (let cursor = offsets[row]!; cursor < offsets[row + 1]!; cursor++) {
            if (column[cursor] === series) members.push({ position: positions[cursor]!, row });
        }
    }
    return members.sort((a, b) => a.position - b.position);
}

/** A work's warnings by weight: the real ones; the creator's choice not to warn, which is common and comes after
 * them; and "no archive warnings apply", which says nothing a card needs to show. */
export function splitWarnings(warnings: readonly CodeLabel[]): {
    real: CodeLabel[];
    notWarned: CodeLabel | null;
    none: CodeLabel | null;
} {
    return {
        real: warnings.filter((warning) => warning.short !== "none" && warning.short !== "chose-not-to-warn"),
        notWarned: warnings.find((warning) => warning.short === "chose-not-to-warn") ?? null,
        none: warnings.find((warning) => warning.short === "none") ?? null,
    };
}

export type Slip = { kind: "warning"; warning: CodeLabel } | { kind: "series"; name: string; position: number } | Tag;

/** The tags a card offers, most telling first: two relationships, the freeforms, then characters to make five.
 * While searching, the first other tag that matches a search word joins after the relationships. */
function keyTags(tags: readonly Tag[], terms: readonly string[]): Tag[] {
    const relationships = tags.filter((tag) => tag.kind === "relationship").slice(0, 2);
    const freeforms = tags.filter((tag) => tag.kind === "freeform");
    const characters = tags.filter((tag) => tag.kind === "character");
    const chosen = [...relationships, ...freeforms.slice(0, 7 - relationships.length)];
    if (chosen.length < 5) chosen.push(...characters.slice(0, 5 - chosen.length));
    const match = tags.find(
        (tag) => !chosen.includes(tag) && terms.some((term) => ` ${normalise(tag.name)}`.includes(` ${term}`)),
    );
    if (match) chosen.splice(relationships.length, 0, match);
    return chosen.slice(0, 8);
}

/** The slips of a card in order: the real warnings, the first series, then the key tags; and how many others the
 * work has. The card shows as many as fit on one line. */
export function cardSlips(work: Work, terms: readonly string[]): { slips: Slip[]; rest: number } {
    const { real, notWarned } = splitWarnings(work.warnings);
    const warnings = notWarned ? [...real, notWarned] : real;
    const series = work.series.slice(0, 1);
    const tags = keyTags(work.tags, terms);
    const slips: Slip[] = [
        ...warnings.map((warning) => ({ kind: "warning" as const, warning })),
        ...series.map(({ name, position }) => ({ kind: "series" as const, name, position })),
        ...tags,
    ];
    return { slips, rest: work.series.length + work.tags.length - series.length - tags.length };
}
