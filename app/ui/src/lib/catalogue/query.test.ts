import { describe, expect, it } from "vitest";
import type { SyntheticWork } from "../library/fixture";
import type { Catalogue } from "./catalogue";
import { markRows } from "./catalogue";
import { catalogueWith, TODAY } from "./fixture";
import type { CatalogueState } from "./query";
import {
    clearAll,
    clearFacet,
    countMatches,
    DEFAULT_STATE,
    isLanding,
    parseWordCount,
    pressValue,
    runQuery,
    setChoice,
    setRange,
    setText,
    totalFilterCount,
    waysOut,
} from "./query";

const NONE_HIDDEN = new Uint8Array(0);

function rows(catalogue: Catalogue, state: Partial<CatalogueState>, hidden = NONE_HIDDEN): number[] {
    return Array.from(runQuery(catalogue, { ...DEFAULT_STATE, ...state }, hidden).rows);
}

function choose(...choices: [keyof Catalogue["facets"], string, "include" | "exclude"][]): CatalogueState {
    return choices.reduce((state, [facet, value, choice]) => setChoice(state, facet, value, choice), DEFAULT_STATE);
}

// Tags: Fluff 0 and Angst 1 (freeforms); fandoms: Fandom One 0 and Fandom Two 1.
const SHELF: SyntheticWork[] = [
    { fandoms: [0], tags: [0, 1], complete: true },
    { fandoms: [0], tags: [0], complete: false, updated: TODAY },
    { fandoms: [1], tags: [1], complete: true },
    { fandoms: [0, 1], tags: [], complete: true },
];

describe("runQuery: facets", () => {
    const catalogue = catalogueWith(SHELF);

    it("counts each value as what choosing it would give, ignoring the facet's own choice", () => {
        const result = runQuery(catalogue, choose(["fandom", "Fandom Two", "include"]), NONE_HIDDEN);
        expect(Array.from(result.rows)).toEqual([2, 3]);
        expect(Array.from(result.counts.fandom)).toEqual([3, 2]);
        // The other facets count only the matches.
        expect(Array.from(result.counts.status)).toEqual([2, 0, 0]);
    });

    it("counts a value of another facet under every other choice", () => {
        const state = choose(["fandom", "Fandom One", "include"], ["status", "complete", "include"]);
        const result = runQuery(catalogue, state, NONE_HIDDEN);
        expect(Array.from(result.rows)).toEqual([0, 3]);
        expect(Array.from(result.counts.status)).toEqual([2, 1, 0]);
        expect(Array.from(result.counts.fandom)).toEqual([2, 2]);
    });

    it("matches any included value, or all of them for tags", () => {
        expect(
            rows(catalogue, choose(["fandom", "Fandom One", "include"], ["fandom", "Fandom Two", "include"])),
        ).toEqual([0, 1, 2, 3]);
        expect(rows(catalogue, choose(["freeform", "Fluff", "include"], ["freeform", "Angst", "include"]))).toEqual([
            0,
        ]);
    });

    it("leaves out every work that holds an excluded value", () => {
        expect(rows(catalogue, choose(["freeform", "Angst", "exclude"]))).toEqual([1, 3]);
        expect(rows(catalogue, choose(["freeform", "Fluff", "include"], ["freeform", "Angst", "exclude"]))).toEqual([
            1,
        ]);
    });

    it("ignores a value key the facet does not have", () => {
        expect(rows(catalogue, choose(["fandom", "Not a fandom", "include"]))).toEqual([0, 1, 2, 3]);
    });
});

describe("runQuery: ranges", () => {
    const catalogue = catalogueWith([999, 1_000, 4_999, 5_000].map((words, row) => ({ words, published: 100 + row })));

    it("includes the lower end and leaves out the upper end", () => {
        expect(rows(catalogue, setRange(DEFAULT_STATE, "length", { from: 1_000, to: 5_000 }))).toEqual([1, 2]);
    });

    it("leaves an end open when it is missing", () => {
        expect(rows(catalogue, setRange(DEFAULT_STATE, "length", { from: 1_000 }))).toEqual([1, 2, 3]);
        expect(rows(catalogue, setRange(DEFAULT_STATE, "length", { to: 1_000 }))).toEqual([0]);
        expect(rows(catalogue, setRange(DEFAULT_STATE, "published", { from: 102 }))).toEqual([2, 3]);
    });

    it("combines a range with the facet's own values", () => {
        const state = setRange(setChoice(DEFAULT_STATE, "length", "1k-10k", "include"), "length", { to: 4_999 });
        expect(rows(catalogue, state)).toEqual([1]);
    });
});

describe("runQuery: hidden works", () => {
    const catalogue = catalogueWith(SHELF);
    const hidden = markRows(catalogue, [catalogue.library.id[0]!]);

    it("leaves hidden works out of the results and the counts, and says how many matched", () => {
        const result = runQuery(catalogue, choose(["freeform", "Angst", "include"]), hidden);
        expect(Array.from(result.rows)).toEqual([2]);
        expect(result.hiddenMatched).toBe(1);
        expect(Array.from(result.counts.freeform)).toEqual([1, 1, 0, 0]);
    });

    it("shows them on request", () => {
        const state = { ...choose(["freeform", "Angst", "include"]), showHidden: true };
        const result = runQuery(catalogue, state, hidden);
        expect(Array.from(result.rows)).toEqual([0, 2]);
        expect(result.hiddenMatched).toBe(1);
    });
});

describe("runQuery: order and pages", () => {
    const catalogue = catalogueWith([
        { title: "Banana", words: 300, updated: TODAY - 5 },
        { title: "apple coffee", words: 100, updated: TODAY - 1 },
        { title: "Coffee", words: 200, updated: TODAY - 9 },
        { title: "Cherry", words: 400, updated: TODAY - 3, tags: [2] },
    ]);

    it("puts the most recently added first by default, and for best match without search words", () => {
        expect(rows(catalogue, {})).toEqual([0, 1, 2, 3]);
        expect(rows(catalogue, { sort: "best" })).toEqual([0, 1, 2, 3]);
    });

    it("sorts by best match while there are search words, the newest first among equals", () => {
        // Title matches score 10, the tag "Coffee" 4.
        expect(rows(catalogue, { text: "coffee" })).toEqual([1, 2, 3]);
        expect(rows(catalogue, { text: "coffee", sort: "words" })).toEqual([3, 2, 1]);
    });

    it("follows each sort", () => {
        expect(rows(catalogue, { sort: "updated" })).toEqual([1, 3, 0, 2]);
        expect(rows(catalogue, { sort: "updated-old" })).toEqual([2, 0, 3, 1]);
        expect(rows(catalogue, { sort: "words" })).toEqual([3, 0, 2, 1]);
        expect(rows(catalogue, { sort: "words-short" })).toEqual([1, 2, 0, 3]);
        expect(rows(catalogue, { sort: "title" })).toEqual([1, 0, 3, 2]);
    });

    it("keeps the page within the results", () => {
        const many = catalogueWith(Array.from({ length: 60 }, () => ({})));
        const last = runQuery(many, { ...DEFAULT_STATE, page: 9 }, NONE_HIDDEN);
        expect([last.page, last.pages, last.pageRows.length, last.pageRows[0]]).toEqual([3, 3, 10, 50]);
        const wide = runQuery(many, { ...DEFAULT_STATE, page: 2, pageSize: 50 }, NONE_HIDDEN);
        expect([wide.page, wide.pages, wide.pageRows.length]).toEqual([2, 2, 10]);
        expect(runQuery(catalogueWith([]), DEFAULT_STATE, NONE_HIDDEN).pages).toBe(1);
    });
});

describe("the state", () => {
    it("is the landing state with no words, no choice, no range and not browse all", () => {
        expect(isLanding(DEFAULT_STATE)).toBe(true);
        expect(isLanding({ ...DEFAULT_STATE, text: " — " })).toBe(true);
        expect(isLanding({ ...DEFAULT_STATE, text: "coffee" })).toBe(false);
        expect(isLanding({ ...DEFAULT_STATE, browseAll: true })).toBe(false);
        expect(isLanding(setRange(DEFAULT_STATE, "added", { from: 1 }))).toBe(false);
        const chosen = setChoice(DEFAULT_STATE, "fandom", "Fandom One", "include");
        expect(isLanding(chosen)).toBe(false);
        expect(isLanding(setChoice(chosen, "fandom", "Fandom One", null))).toBe(true);
    });

    it("goes back to page 1 when a filter changes, and clears a facet's values and range together", () => {
        const state = setRange(setChoice({ ...DEFAULT_STATE, page: 4 }, "length", "1k-10k", "include"), "length", {
            from: 2,
        });
        expect(state.page).toBe(1);
        expect(isLanding(clearFacet(state, "length"))).toBe(true);
    });
});

describe("the commands", () => {
    it("sort by best match when a search starts, and keep a sort chosen during it", () => {
        const started = setText({ ...DEFAULT_STATE, sort: "words", page: 3 }, "cof");
        expect([started.sort, started.page]).toEqual(["best", 1]);
        expect(setText({ ...started, sort: "title" }, "coffee").sort).toBe("title");
        expect(setText({ ...DEFAULT_STATE, sort: "words" }, " — ").sort).toBe("words");
    });

    it("include a value on one press and let it go on the next; leave it out the same way", () => {
        const included = pressValue(DEFAULT_STATE, "fandom", "Fandom One", false);
        expect(included.choices.fandom?.get("Fandom One")).toBe("include");
        expect(pressValue(included, "fandom", "Fandom One", false).choices.fandom).toBeUndefined();
        const left = pressValue(included, "fandom", "Fandom One", true);
        expect(left.choices.fandom?.get("Fandom One")).toBe("exclude");
        expect(pressValue(left, "fandom", "Fandom One", false).choices.fandom).toBeUndefined();
        expect(pressValue(left, "fandom", "Fandom One", true).choices.fandom).toBeUndefined();
    });

    it("count every choice and range, and clear them with the search words", () => {
        const state = {
            ...setRange(choose(["fandom", "Fandom One", "include"], ["freeform", "Angst", "exclude"]), "length", {
                to: 9,
            }),
            text: "coffee",
            browseAll: true,
            sort: "words" as const,
        };
        expect(totalFilterCount(state)).toBe(3);
        const cleared = clearAll(state);
        expect(totalFilterCount(cleared)).toBe(0);
        expect(isLanding(cleared)).toBe(true);
        expect(cleared.sort).toBe("words");
    });
});

describe("parseWordCount", () => {
    it("reads a word count as a person types it", () => {
        expect(["20000", "20,000", " 20 000 ", "20k", "20K"].map((text) => parseWordCount(text, "en-GB"))).toEqual([
            20_000, 20_000, 20_000, 20_000, 20_000,
        ]);
        expect(parseWordCount("1.5k", "en-GB")).toBe(1_500);
    });

    it("reads the locale's own grouping and decimal mark", () => {
        expect(parseWordCount("20.000", "de")).toBe(20_000);
        expect(parseWordCount("1,5k", "de")).toBe(1_500);
        expect(parseWordCount("20\u202f000", "fr")).toBe(20_000);
        expect(parseWordCount("20.000", "en-GB")).toBe(20);
    });

    it("gives null for anything else", () => {
        expect(["", "k", "lots", "-5", "5kk"].map((text) => parseWordCount(text, "en-GB"))).toEqual([
            null,
            null,
            null,
            null,
            null,
        ]);
    });
});

describe("countMatches", () => {
    const catalogue = catalogueWith(SHELF);

    it("agrees with the query, hidden works left out unless shown", () => {
        const hidden = markRows(catalogue, [catalogue.library.id[0]!]);
        const state = choose(["freeform", "Angst", "include"]);
        expect(countMatches(catalogue, state, hidden)).toBe(runQuery(catalogue, state, hidden).rows.length);
        expect(countMatches(catalogue, { ...state, showHidden: true }, hidden)).toBe(2);
    });
});

describe("waysOut", () => {
    const catalogue = catalogueWith(SHELF.map((work, row) => ({ ...work, title: row === 2 ? "Coffee" : "Tea" })));

    it("counts what dropping the search or each facet would give", () => {
        const state = {
            ...choose(["fandom", "Fandom One", "include"], ["status", "progress", "include"]),
            text: "coffee",
        };
        expect(runQuery(catalogue, state, NONE_HIDDEN).rows).toHaveLength(0);
        expect(waysOut(catalogue, state, NONE_HIDDEN)).toEqual({
            search: 1,
            facets: [
                { key: "fandom", count: 0 },
                { key: "status", count: 0 },
            ],
        });
        const fewer = { ...choose(["status", "progress", "include"]), text: "coffee" };
        expect(waysOut(catalogue, fewer, NONE_HIDDEN)).toEqual({ search: 1, facets: [{ key: "status", count: 1 }] });
    });

    it("counts hidden works only while they are shown", () => {
        const state = { ...choose(["status", "progress", "include"]), text: "coffee" };
        const hidden = markRows(catalogue, [catalogue.library.id[1]!]);
        expect(waysOut(catalogue, state, hidden).search).toBe(0);
        expect(waysOut(catalogue, { ...state, showHidden: true }, hidden).search).toBe(1);
    });
});

describe("runQuery at library scale", () => {
    // Large enough that an accidental quadratic step shows as a slow test.
    const catalogue = catalogueWith(
        Array.from({ length: 20_000 }, (_, row) => ({
            title: `Work ${row} ${row % 7 === 0 ? "coffee" : "tea"}`,
            fandoms: [row % 2],
            tags: row % 3 === 0 ? [0, 1] : [2],
            words: (row * 37) % 120_000,
            complete: row % 5 !== 0,
            published: TODAY - (row % 2_000),
            updated: TODAY - (row % 900),
        })),
    );

    it("agrees with a direct count", () => {
        const state = {
            ...choose(["fandom", "Fandom One", "include"], ["freeform", "Fluff", "include"]),
            text: "coffee",
        };
        const result = runQuery(catalogue, state, NONE_HIDDEN);
        let expected = 0;
        for (let row = 0; row < 20_000; row++) if (row % 7 === 0 && row % 2 === 0 && row % 3 === 0) expected++;
        expect(result.rows).toHaveLength(expected);
        expect(result.counts.fandom[0]).toBe(expected);
    });
});
