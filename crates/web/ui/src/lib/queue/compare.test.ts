import { describe, expect, it } from "vitest";
import { catalogueWith, TODAY } from "../catalogue/fixture";
import { readWork } from "../catalogue/work";
import type { SyntheticWork } from "../library/fixture";
import type { ReadSummary } from "../sync/reads";
import { compareCandidates } from "./compare";

function candidates(works: readonly SyntheticWork[], reads: ReadonlyMap<number, ReadSummary> = new Map()) {
    const catalogue = catalogueWith(works, reads);
    return works.map((_, row) => readWork(catalogue, row));
}

const read = (id: number): [number, ReadSummary] => [id, { full: 1, updates: 0, last: TODAY }];

describe("compareCandidates", () => {
    it("marks what sets one candidate apart", () => {
        const works = candidates(
            [
                { words: 120_000, updated: 19_500 },
                { words: 4_000, complete: false, updated: 19_900 },
                { words: 30_000, updated: 19_500 },
            ],
            new Map([read(900_000_000), read(900_000_002)]),
        );
        expect(compareCandidates(works).marks).toEqual([
            { length: "longest" },
            { length: "shortest", status: "only-wip", updated: "most-recent", read: "only-unread" },
            {},
        ]);
    });

    it("marks nothing that two candidates share", () => {
        const works = candidates([
            { words: 9_000, complete: false, updated: 19_000 },
            { words: 9_000, complete: false, updated: 19_000 },
            { words: 2_000, updated: 18_000 },
        ]);
        expect(compareCandidates(works).marks).toEqual([{}, {}, { length: "shortest", status: "only-complete" }]);
    });

    it("leaves out the only complete work when there are just two", () => {
        const works = candidates([{ complete: false }, {}]);
        expect(compareCandidates(works).marks).toEqual([{ status: "only-wip" }, {}]);
    });

    it("finds the rows that are the same for all, and never the summary", () => {
        const works = candidates([
            { words: 12_000, tags: [3, 0], summary: "Same" },
            { words: 12_000, tags: [3, 1], summary: "Same" },
        ]);
        const { same } = compareCandidates(works);
        expect(same.has("length")).toBe(true);
        expect(same.has("relationships")).toBe(true);
        expect(same.has("tags")).toBe(false);
        expect(same.has("summary")).toBe(false);
    });

    it("never calls a row with a mark the same for all", () => {
        const works = candidates([{ words: 12_000 }, { words: 48_000 }]);
        const { marks, same } = compareCandidates(works);
        expect(marks).toEqual([{ length: "shortest" }, { length: "longest" }]);
        expect(same.has("length")).toBe(false);
    });

    it("compares nothing for a single candidate, but still measures its length", () => {
        const comparison = compareCandidates(candidates([{ words: 7_000, complete: false }]));
        expect(comparison).toEqual({ marks: [{}], same: new Set(), most: 7_000 });
    });
});
