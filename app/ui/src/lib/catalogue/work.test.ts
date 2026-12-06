import { describe, expect, it } from "vitest";
import { catalogueWith } from "./fixture";
import { cardSlips, readWork, seriesMembers } from "./work";

// Tags: Fluff 0, Angst 1, Coffee 2 and Coffee: Black 6 are freeforms; Alice/Bob 3 a relationship; Alice 4 and Bob 5
// characters. Warnings: 1 none, 2 chose not to warn, 4 violence, 8 death.
const catalogue = catalogueWith([
    { authors: [1], tags: [4, 0, 3, 5], warnings: 2 | 8, complete: false, series: [{ i: 0, pos: 3 }] },
    { authors: [], tags: [2, 6], warnings: 1, series: [{ i: 0, pos: 1 }] },
]);

describe("readWork", () => {
    it("names what the row holds, from the dictionaries", () => {
        const work = readWork(catalogue, 0);
        expect(work.authors).toEqual([{ u: "beta", p: "bee" }]);
        expect(work.tags.map((tag) => `${tag.kind}:${tag.name}`)).toEqual([
            "character:Alice",
            "freeform:Fluff",
            "relationship:Alice/Bob",
            "character:Bob",
        ]);
        expect(work.warnings.map((warning) => warning.short)).toEqual(["chose-not-to-warn", "death"]);
        expect(work.series).toEqual([{ series: 0, name: "The Series", position: 3 }]);
        expect(work.chaptersTotal).toBeNull();
        expect(work.rating?.short).toBe("G");
    });
});

describe("seriesMembers", () => {
    it("lists the held works of a series by position", () => {
        expect(seriesMembers(catalogue, 0)).toEqual([
            { position: 1, row: 1 },
            { position: 3, row: 0 },
        ]);
    });
});

describe("cardSlips", () => {
    it("puts real warnings first, the creator's choice not to warn after them, then the series and key tags", () => {
        const { slips, rest } = cardSlips(readWork(catalogue, 0), []);
        expect(slips.map((slip) => (slip.kind === "warning" ? slip.warning.short : slip.kind))).toEqual([
            "death",
            "chose-not-to-warn",
            "series",
            "relationship",
            "freeform",
            "character",
            "character",
        ]);
        expect(rest).toBe(0);
    });

    it("leaves out 'no archive warnings apply'", () => {
        expect(cardSlips(readWork(catalogue, 1), []).slips.some((slip) => slip.kind === "warning")).toBe(false);
    });

    it("brings in a tag that matches a search word, and counts the tags left over", () => {
        const many = catalogueWith([{ tags: [3, 0, 1, 2, 6, 6, 6, 6, 4] }]);
        const plain = cardSlips(readWork(many, 0), []);
        expect(
            plain.slips.some((slip) => slip.kind !== "warning" && slip.kind !== "series" && slip.name === "Alice"),
        ).toBe(false);
        expect(plain.rest).toBe(9 - plain.slips.length);
        const searched = cardSlips(readWork(many, 0), ["alice"]);
        expect(searched.slips[1]).toEqual({ kind: "character", name: "Alice" });
    });
});
