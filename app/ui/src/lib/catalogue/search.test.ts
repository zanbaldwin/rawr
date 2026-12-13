import { describe, expect, it } from "vitest";
import type { SyntheticWork } from "../library/fixture";
import { catalogueWith } from "./fixture";
import { highlight, narrows, normalise, search, searchTerms } from "./search";

function scores(works: SyntheticWork[], query: string): number[] {
    return Array.from(search(catalogueWith(works).search, searchTerms(query)));
}

describe("normalise and searchTerms", () => {
    it("folds case and diacritics and turns each run of other characters into one space", () => {
        expect(normalise("Café  Crème—Brûlée!")).toBe("cafe creme brulee ");
    });

    it("folds plain text the same way as the full rule, for every character of the plain ranges", () => {
        const full = (text: string) =>
            text
                .normalize("NFD")
                .replace(/\p{M}/gu, "")
                .toLowerCase()
                .replace(/[^\p{L}\p{N}]+/gu, " ");
        const plain = [
            ...Array.from({ length: 0xc0 }, (_, code) => code),
            ...Array.from({ length: 0x70 }, (_, at) => 0x2000 + at),
        ].map((code) => `x${String.fromCharCode(code)}y`);
        for (const text of plain) expect(normalise(text)).toBe(full(text));
        expect(normalise("Naïve “Café” — ½ ²")).toBe(full("Naïve “Café” — ½ ²"));
    });

    it("takes each word of a query once, in the order typed", () => {
        expect(searchTerms("  The the CAFÉ, the ")).toEqual(["the", "cafe"]);
        expect(searchTerms(" — ")).toEqual([]);
    });
});

describe("search", () => {
    // The fixture's authors are "alpha" (index 0) and "beta" with the pseudonym "bee" (index 1);
    // its tags include "Coffee" (index 2), and its series is "The Series".
    it("weighs the best field a term starts a word in", () => {
        const works: SyntheticWork[] = [
            { title: "Coffee Shop" },
            { title: "Tea", tags: [2] },
            { title: "Tea", summary: "A coffee story" },
            { title: "Tea", authors: [1] },
        ];
        expect(scores(works, "coffee")).toEqual([10, 4, 2, 0]);
        expect(scores(works, "bee")).toEqual([0, 0, 0, 8]);
        expect(scores(works, "series")).toEqual([0, 0, 0, 0]);
        expect(scores([{ series: [{ i: 0, pos: 1 }] }], "series")).toEqual([4]);
    });

    it("matches only at the start of a word", () => {
        expect(scores([{ title: "Toffee" }, { title: "Coffee-house" }], "offee house")).toEqual([0, 0]);
        expect(scores([{ title: "Coffee-house" }], "hou")).toEqual([10]);
    });

    it("needs every term, and sums their best fields", () => {
        const works: SyntheticWork[] = [{ title: "Coffee" }, { title: "Coffee", authors: [] }];
        expect(scores(works, "coffee alpha")).toEqual([18, 0]);
        expect(scores(works, "coffee anonymous")).toEqual([0, 18]);
    });

    it("adds a bonus when several terms appear as a phrase in the title", () => {
        expect(scores([{ title: "The Coffee Shop" }], "coffee shop")).toEqual([26]);
        expect(scores([{ title: "The Coffee Shop" }], "shop coffee")).toEqual([20]);
    });

    it("ignores case and diacritics on both sides", () => {
        expect(scores([{ title: "Crème Brûlée" }], "CREME brulee")).toEqual([26]);
    });

    it("searches the plain text of a summary", () => {
        const works = [{ summary: "<p>Paris&#160;<em>at</em></p><p>night &amp; day</p>" }];
        expect(scores(works, "paris at night day")).toEqual([8]);
        expect(scores(works, "em")).toEqual([0]);
    });
});

describe("a search that narrows the last one", () => {
    it("narrows when each earlier word starts a new one", () => {
        expect(narrows(["co"], ["cof"])).toBe(true);
        expect(narrows(["co"], ["tea", "coffee"])).toBe(true);
        expect(narrows(["coffee"], ["co"])).toBe(false);
        expect(narrows(["co", "tea"], ["coffee"])).toBe(false);
    });

    it("gives the same scores from the last matches as from every work", () => {
        const works: SyntheticWork[] = [
            { title: "Coffee Shop" },
            { title: "Cold Tea", tags: [2] },
            { title: "Tea", summary: "A coffee story" },
            { title: "Cocoa" },
        ];
        const fields = catalogueWith(works).search;
        const before = search(fields, ["co"]);
        for (const terms of [["cof"], ["coffee", "shop"], ["tea", "co"]]) {
            expect(Array.from(search(fields, terms, before))).toEqual(Array.from(search(fields, terms)));
        }
    });
});

describe("highlight", () => {
    const marked = (text: string, terms: string[]) =>
        highlight(text, terms).map((segment) => (segment.match ? `[${segment.text}]` : segment.text));

    it("marks matches at the start of a word, keeping the original characters", () => {
        expect(marked("Crème Brûlée", ["creme"])).toEqual(["[Crème]", " Brûlée"]);
        expect(marked("(Coffee) and toffee", ["coffee", "offee"])).toEqual(["(", "[Coffee]", ") and toffee"]);
        expect(marked("Coffeehouse", ["coffee"])).toEqual(["[Coffee]", "house"]);
    });

    it("prefers the longest term", () => {
        expect(marked("Coffeehouse", ["coffee", "coffeehouse"])).toEqual(["[Coffeehouse]"]);
    });

    it("keeps combining marks with the letter they follow", () => {
        expect(marked("Café au lait", ["cafe", "lait"])).toEqual(["[Café]", " au ", "[lait]"]);
    });

    it("returns the text as one plain segment without terms", () => {
        expect(highlight("Coffee", [])).toEqual([{ text: "Coffee", match: false }]);
        expect(highlight("", ["coffee"])).toEqual([]);
    });
});
