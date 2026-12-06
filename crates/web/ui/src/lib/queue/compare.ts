// The comparison of the candidates: which facts are the same for all of
// them, and what sets one apart from the others.

import type { Work } from "../catalogue/work";
import { tagNames } from "../catalogue/work";
import { assertNever } from "../result";

/** The comparison's rows, in the order of a choice: what it is about, how long, how finished, whether you know it,
 * then what to expect, then the archive's own facts. */
export const COMPARE_ROWS = [
    "fandom",
    "relationships",
    "length",
    "status",
    "updated",
    "read",
    "rating",
    "warnings",
    "tags",
    "summary",
    "versions",
] as const;
export type CompareRow = (typeof COMPARE_ROWS)[number];

/** What sets one candidate apart. Each belongs to one row, and a row has at most one per candidate. */
export type Mark = "longest" | "shortest" | "only-wip" | "only-complete" | "most-recent" | "only-unread";

export interface CandidateComparison {
    /** By candidate, in the order given. */
    marks: readonly Partial<Record<CompareRow, Mark>>[];
    /** The rows whose fact is the same for every candidate. None with fewer than two. */
    same: ReadonlySet<CompareRow>;
    /** The most words of any candidate, to draw each length against. */
    most: number;
}

/** The freeforms that "Top tags" shows and compares. */
export const TOP_TAGS = 5;

/** What a row compares: exact values, so that a row with a mark is never the same for all. The summary never is. */
function keyOf(row: CompareRow, work: Work): string | number {
    switch (row) {
        case "fandom":
            return work.fandoms.join("|");
        case "relationships":
            return tagNames(work, "relationship").join("|");
        case "length":
            return work.words;
        case "status":
            return work.state.status;
        case "updated":
            return work.updated;
        case "read":
            return work.state.read === "unread" ? "unread" : "read";
        case "rating":
            return work.rating?.short ?? "";
        case "warnings":
            return work.warnings.map((warning) => warning.short).join("|");
        case "tags":
            return tagNames(work, "freeform").slice(0, TOP_TAGS).join("|");
        case "summary":
            return work.id;
        case "versions":
            return `${work.versions}${work.notice}`;
        default:
            return assertNever(row);
    }
}

/** The one candidate that `test` picks out, or -1 when none or several do. */
function onlyOne(works: readonly Work[], test: (work: Work) => boolean): number {
    const picked = works.flatMap((work, index) => (test(work) ? [index] : []));
    return picked.length === 1 ? picked[0]! : -1;
}

export function compareCandidates(works: readonly Work[]): CandidateComparison {
    const marks: Partial<Record<CompareRow, Mark>>[] = works.map(() => ({}));
    const words = works.map((work) => work.words);
    const most = Math.max(0, ...words);
    if (works.length < 2) return { marks, same: new Set(), most };

    const fewest = Math.min(...words);
    const mark = (index: number, row: CompareRow, value: Mark) => {
        if (index >= 0) marks[index]![row] = value;
    };
    if (most !== fewest) {
        mark(
            onlyOne(works, (work) => work.words === most),
            "length",
            "longest",
        );
        mark(
            onlyOne(works, (work) => work.words === fewest),
            "length",
            "shortest",
        );
    }
    mark(
        onlyOne(works, (work) => !work.complete),
        "status",
        "only-wip",
    );
    // With two candidates, "only complete" says no more than the other's "only WIP".
    if (works.length > 2)
        mark(
            onlyOne(works, (work) => work.complete),
            "status",
            "only-complete",
        );
    const newest = Math.max(...works.map((work) => work.updated));
    mark(
        onlyOne(works, (work) => work.updated === newest),
        "updated",
        "most-recent",
    );
    mark(
        onlyOne(works, (work) => work.state.read === "unread"),
        "read",
        "only-unread",
    );

    const same = new Set(
        COMPARE_ROWS.filter((row) => {
            const first = keyOf(row, works[0]!);
            return works.every((work) => keyOf(row, work) === first);
        }),
    );
    return { marks, same, most };
}
