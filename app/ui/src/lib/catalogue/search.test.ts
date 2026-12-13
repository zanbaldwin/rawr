import { describe, expect, it } from "vitest";
import { decode } from "../library/decode";
import type { SyntheticWork } from "../library/fixture";
import { indexWith } from "../library/fixture";
import type { TextOf } from "./search";
import { buildSearchFields, highlight, narrows, normalise, search, searchTerms } from "./search";

function scores(works: SyntheticWork[], query: string, textOf: TextOf = (html) => html): number[] {
    return Array.from(search(buildSearchFields(decode(indexWith(works)), textOf), searchTerms(query)));
}

describe("normalise and searchTerms", () => {
    it("folds case and diacritics and turns each run of other characters into one space", () => {
        expect(normalise("Café  Crème—Brûlée!")).toBe("cafe creme brulee ");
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
        expect(scores([{ summary: "<p>ignored</p>" }], "parsed", () => "parsed words")).toEqual([2]);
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
        const fields = buildSearchFields(decode(indexWith(works)), (html) => html);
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
