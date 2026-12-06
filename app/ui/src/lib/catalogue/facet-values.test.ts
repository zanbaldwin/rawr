import { describe, expect, it } from "vitest";
import { listValues } from "./facet-values";
import { catalogueWith } from "./fixture";

// Freeforms in value order: Fluff, Angst, Coffee, Coffee: Black.
const { facets } = catalogueWith([{}]);
const counts = Uint32Array.from([3, 9, 0, 5]);

describe("listValues", () => {
    it("shows every value of a short group, in order", () => {
        expect(listValues(facets.freeform, counts, undefined, { top: 0, expanded: false, filter: "" })).toEqual({
            shown: [0, 1, 2, 3],
            more: 0,
            withWorks: 3,
        });
    });

    it("shows the chosen values, then the largest others with works", () => {
        const chosen = new Map([["Coffee", "exclude" as const]]);
        expect(listValues(facets.freeform, counts, chosen, { top: 2, expanded: false, filter: "" })).toEqual({
            shown: [2, 1, 3],
            more: 1,
            withWorks: 3,
        });
    });

    it("narrows an expanded group by the filter text, folding case and accents", () => {
        const list = listValues(facets.freeform, counts, undefined, { top: 1, expanded: true, filter: " CÖF" });
        expect(list.shown).toEqual([3]);
        expect(
            listValues(facets.freeform, counts, undefined, { top: 1, expanded: false, filter: "cof" }).shown,
        ).toEqual([1]);
    });
});
