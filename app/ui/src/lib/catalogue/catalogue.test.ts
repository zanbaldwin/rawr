import { describe, expect, it } from "vitest";
import { markRows } from "./catalogue";
import { catalogueWith, heldKeys, TODAY } from "./fixture";
import { workState } from "./work-states";

const DAY_S = 86_400;

describe("work states", () => {
    it("tells complete, in progress and stale apart, stale after two years without an update", () => {
        const catalogue = catalogueWith([
            { complete: true, updated: TODAY - 3_000 },
            { complete: false, updated: TODAY - 730 },
            { complete: false, updated: TODAY - 731 },
        ]);
        expect([0, 1, 2].map((row) => workState(catalogue.states, row).status)).toEqual([
            "complete",
            "progress",
            "stale",
        ]);
    });

    it("is updated since read when the newest version landed after the last read", () => {
        const catalogue = catalogueWith(
            [
                { id: 900_000_001, added: (TODAY - 10) * DAY_S },
                { id: 900_000_002, added: (TODAY - 10) * DAY_S },
                { id: 900_000_003, added: (TODAY - 10) * DAY_S + 3_600 },
            ],
            new Map([
                [900_000_002, { full: 1, updates: 0, last: TODAY - 10 }],
                [900_000_003, { full: 1, updates: 0, last: TODAY - 11 }],
            ]),
        );
        expect([0, 1, 2].map((row) => workState(catalogue.states, row))).toEqual([
            { status: "complete", read: "unread", lastRead: null, cadence: null },
            { status: "complete", read: "read", lastRead: TODAY - 10, cadence: null },
            { status: "complete", read: "updated", lastRead: TODAY - 11, cadence: null },
        ]);
    });

    it("estimates the cadence of a work in progress from its history", () => {
        const catalogue = catalogueWith([
            {
                complete: false,
                chapters: 3,
                published: TODAY - 300,
                updated: TODAY - 100,
                history: [{ updated: TODAY - 200, chapters: 2 }],
            },
        ]);
        expect(workState(catalogue.states, 0).cadence).toEqual({
            gap: 100,
            due: TODAY,
            overdue: 1,
            likely: false,
        });
    });
});

describe("facets", () => {
    it("puts each length into its bucket, the lower end included", () => {
        const catalogue = catalogueWith([999, 1_000, 9_999, 50_000, 100_000].map((words) => ({ words })));
        expect([0, 1, 2, 3, 4].map((row) => heldKeys(catalogue, "length", row))).toEqual([
            ["under-1k"],
            ["1k-10k"],
            ["1k-10k"],
            ["50k-100k"],
            ["100k-plus"],
        ]);
    });

    it("reads the ratings from the code table and the warnings from the bitmask", () => {
        const catalogue = catalogueWith([
            { rating: 3, warnings: 4 | 8 },
            { rating: 5, warnings: 0 },
        ]);
        expect(heldKeys(catalogue, "rating", 0)).toEqual(["E"]);
        expect(heldKeys(catalogue, "rating", 1)).toEqual(["?"]);
        expect(heldKeys(catalogue, "warning", 0)).toEqual(["violence", "death"]);
        expect(heldKeys(catalogue, "warning", 1)).toEqual([]);
        expect(catalogue.facets.rating.values.map((value) => value.label)).toEqual([
            "General",
            "Teen",
            "Mature",
            "Explicit",
            "Not rated",
            "Unknown",
        ]);
    });

    it("splits the tags by kind", () => {
        // Fluff (freeform), Alice/Bob (relationship), Alice and Bob (characters).
        const catalogue = catalogueWith([{ tags: [0, 3, 4, 5] }]);
        expect(heldKeys(catalogue, "relationship", 0)).toEqual(["Alice/Bob"]);
        expect(heldKeys(catalogue, "character", 0)).toEqual(["Alice", "Bob"]);
        expect(heldKeys(catalogue, "freeform", 0)).toEqual(["Fluff"]);
        expect(catalogue.facets.character.mode).toBe("all");
        expect(catalogue.facets.fandom.mode).toBe("any");
    });

    it("sorts the last update into buckets by today", () => {
        const catalogue = catalogueWith(
            [30, 31, 365, 366, 730, 731, 1_826, 1_827].map((ago) => ({ updated: TODAY - ago })),
        );
        expect(Array.from({ length: 8 }, (_, row) => heldKeys(catalogue, "updated", row)[0])).toEqual([
            "30d",
            "year",
            "year",
            "2y",
            "2y",
            "5y",
            "5y",
            "old",
        ]);
    });

    it("marks the archive states and the versions held", () => {
        const recently = (TODAY - 30) * DAY_S;
        const catalogue = catalogueWith([
            { notice: true, versions: 3, added: recently },
            { versions: 7, added: recently - 1 },
            { added: recently },
            {
                complete: false,
                chapters: 3,
                published: TODAY - 300,
                updated: TODAY - 150,
                added: recently - DAY_S,
            },
        ]);
        expect([0, 1, 2, 3].map((row) => heldKeys(catalogue, "archive", row))).toEqual([
            ["notice", "versions", "recent", "changed"],
            ["versions"],
            ["recent"],
            ["likely"],
        ]);
        expect([0, 1, 2].map((row) => heldKeys(catalogue, "versions", row))).toEqual([["3"], ["4"], ["1"]]);
    });

    it("gives the range facets the right columns", () => {
        const catalogue = catalogueWith([{ words: 1_234, published: 100, updated: 200, added: 300 * DAY_S + 5 }]);
        expect(catalogue.facets.length.range?.column[0]).toBe(1_234);
        expect(catalogue.facets.published.range?.column[0]).toBe(100);
        expect(catalogue.facets.updated.range?.column[0]).toBe(200);
        expect(catalogue.facets.added.range).toMatchObject({ kind: "days" });
        expect(catalogue.facets.added.range?.column[0]).toBe(300);
        expect(catalogue.facets.rating.range).toBeNull();
    });
});

describe("markRows", () => {
    it("marks the rows of the IDs the library holds, and ignores the rest", () => {
        const catalogue = catalogueWith([{ id: 900_000_010 }, { id: 900_000_011 }]);
        expect(Array.from(markRows(catalogue, [900_000_011, 900_000_099]))).toEqual([0, 1]);
    });
});
