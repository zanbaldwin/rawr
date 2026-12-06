import { describe, expect, it } from "vitest";
import type { Catalogue } from "../catalogue/catalogue";
import { buildCatalogue, prepareLibrary } from "../catalogue/catalogue";
import { catalogueWith, TODAY } from "../catalogue/fixture";
import { countMatches } from "../catalogue/query";
import { isoToDays } from "../days";
import { decode } from "../library/decode";
import type { SyntheticWork } from "../library/fixture";
import { indexWith } from "../library/fixture";
import type { PickKey } from "./charts";
import { buildChartColumns } from "./charts";
import { countLibrary, recount } from "./recount";
import type { ChartSelection } from "./selection";
import { brush, isPicked, NO_CHART_SELECTION, pressBin, pressPick, selectionState, setYearOf } from "./selection";

const DAY_S = 86_400;

// Ratings: General 0, Teen 1, Mature 2. Read: the work 900,000,003 was read before its newest version landed.
const catalogue = catalogueWith(
    [
        { words: 300, rating: 0, published: isoToDays("2012-03-01"), added: isoToDays("2020-01-05") * DAY_S },
        { words: 1_000, rating: 1, published: isoToDays("2014-12-31"), added: isoToDays("2021-06-01") * DAY_S },
        { words: 9_999, rating: 0, published: isoToDays("2015-01-01"), added: isoToDays("2021-12-31") * DAY_S },
        { id: 900_000_003, words: 20_000, rating: 2, added: isoToDays("2022-01-01") * DAY_S, versions: 2 },
        { words: 49_999, rating: 1, complete: false, updated: TODAY - 900 },
        { words: 50_000, rating: 0, complete: false, updated: TODAY - 5 },
        { words: 120_000, rating: 1 },
        { words: 250_000, rating: 0, fandoms: [0, 1] },
    ],
    new Map([[900_000_003, { full: 1, updates: 0, last: isoToDays("2021-01-01") }]]),
);
/** The work with 9,999 words is hidden: the charts and the catalogue both leave it out. */
const hidden = Uint8Array.from([0, 0, 1, 0, 0, 0, 0, 0]);

function picking(key: PickKey, labels: readonly string[], within: Catalogue = catalogue): ChartSelection {
    const { bins } = buildChartColumns(within).picks[key];
    return bins
        .filter((bin) => labels.includes(bin.label))
        .reduce((selection, bin) => pressPick(selection, key, bin), NO_CHART_SELECTION);
}

/** The catalogue state of a selection, after checking that the catalogue shows as many works as the charts match. */
function expectSameCount(within: Catalogue, selection: ChartSelection, mask: Uint8Array) {
    const library = countLibrary(buildChartColumns(within), mask);
    const state = selectionState(within.facets, library, selection);
    expect(countMatches(within, state, mask)).toBe(recount(library, selection).matched);
    return state;
}

describe("the catalogue state of a chart selection", () => {
    const selections: [string, ChartSelection][] = [
        ["lengths on the length facet's edges", brush(NO_CHART_SELECTION, "length", 2, 6)],
        ["lengths between its edges", brush(NO_CHART_SELECTION, "length", 4, 6)],
        ["the longest lengths", pressBin(NO_CHART_SELECTION, "length", 9, false)],
        ["published years", brush(NO_CHART_SELECTION, "year", 2014, 2015)],
        ["years added to rawr", brush(setYearOf(NO_CHART_SELECTION, "added"), "year", 2021, 2021)],
        ["ratings", picking("rating", ["General", "Teen"])],
        ["a status", picking("status", ["Stale work in progress"])],
        ["a read state", picking("read", ["Updated since read"])],
        [
            "choices in several charts",
            { ...picking("rating", ["General", "Teen"]), length: { first: 4, last: 7 }, year: null },
        ],
    ];
    it.each(selections)("shows as many works as the charts match: %s", (_, selection) => {
        expectSameCount(catalogue, selection, hidden);
    });

    it("uses the length facet's values where the bins meet its edges, else a range of words", () => {
        const onEdges = expectSameCount(catalogue, brush(NO_CHART_SELECTION, "length", 2, 6), hidden);
        expect([...(onEdges.choices.length?.keys() ?? [])]).toEqual(["1k-10k", "10k-50k"]);
        expect(onEdges.ranges).toEqual({});
        const between = expectSameCount(catalogue, brush(NO_CHART_SELECTION, "length", 4, 6), hidden);
        expect(between.ranges.length).toEqual({ from: 5_000, to: 50_000 });
        const longest = expectSameCount(catalogue, pressBin(NO_CHART_SELECTION, "length", 9, false), hidden);
        expect(longest.ranges.length).toEqual({ from: 200_000 });
    });
});

describe("the fandom chart", () => {
    // Fandoms 0 to 19 have two works each; 20 and 21 share the last bin, "Other". One work has no fandom.
    const works: SyntheticWork[] = [
        ...Array.from({ length: 40 }, (_, row) => ({ fandoms: [row % 20] })),
        { fandoms: [20] },
        { fandoms: [0, 21] },
        { fandoms: [20, 21] },
        { fandoms: [] },
    ];
    const index = indexWith(works);
    const fandoms = Array.from({ length: 22 }, (_, fandom) => `Fandom ${fandom}`);
    const many = buildCatalogue(
        prepareLibrary(decode({ ...index, dict: { ...index.dict, fandoms } }), (html) => html),
        new Map(),
        TODAY,
    );
    const { bins } = buildChartColumns(many).picks.fandom;
    const allBut = (label: string) =>
        picking(
            "fandom",
            bins.map((bin) => bin.label).filter((each) => each !== label),
            many,
        );
    const noneHidden = new Uint8Array(works.length);
    const fandomless = Uint8Array.from(works, (_, row) => (row === works.length - 1 ? 1 : 0));

    it("counts a work once in the shared bin, and a crossover in each of its bins", () => {
        const library = countLibrary(buildChartColumns(many), noneHidden).picks.fandom;
        expect(library.length).toBe(21);
        expect(library[0]).toBe(3);
        expect(library[20]).toBe(3);
    });

    it("chooses every fandom of the shared bin, and the catalogue shows the same works", () => {
        const other = picking("fandom", ["Other"], many);
        const bin = bins[20]!;
        expect(bin.keys).toEqual(["Fandom 20", "Fandom 21"]);
        expect(isPicked(other, "fandom", bin)).toBe(true);
        expect([...(expectSameCount(many, other, noneHidden).choices.fandom ?? [])]).toEqual([
            ["Fandom 20", "include"],
            ["Fandom 21", "include"],
        ]);
        expect(isPicked(pressPick(other, "fandom", bin), "fandom", bin)).toBe(false);
    });

    it("leaves out the fandoms that are not chosen when that shows the same works", () => {
        const state = expectSameCount(many, allBut("Fandom 5"), fandomless);
        expect([...(state.choices.fandom ?? [])]).toEqual([["Fandom 5", "exclude"]]);
    });

    it("includes the chosen fandoms when a work has none, or mixes a chosen fandom with another", () => {
        expect(expectSameCount(many, allBut("Fandom 5"), noneHidden).choices.fandom?.size).toBe(21);
        expect(expectSameCount(many, allBut("Fandom 0"), fandomless).choices.fandom?.size).toBe(21);
    });
});

describe("the choice in a chart of bars", () => {
    it("takes one bar for a press, lets it go for a second press, and extends the range with Shift", () => {
        const one = pressBin(NO_CHART_SELECTION, "length", 4, false);
        expect(one.length).toEqual({ first: 4, last: 4 });
        expect(pressBin(one, "length", 4, false).length).toBeNull();
        expect(pressBin(one, "length", 7, false).length).toEqual({ first: 7, last: 7 });
        expect(pressBin(one, "length", 2, true).length).toEqual({ first: 2, last: 4 });
        expect(brush(NO_CHART_SELECTION, "length", 6, 3).length).toEqual({ first: 3, last: 6 });
    });

    it("keeps the same selection when a drag or a press changes nothing, so that the charts do not draw again", () => {
        const range = brush(NO_CHART_SELECTION, "length", 3, 6);
        expect(brush(range, "length", 6, 3)).toBe(range);
        expect(pressBin(range, "length", 5, true)).toBe(range);
    });

    it("drops the year choice when the chart counts another date", () => {
        const years = brush(NO_CHART_SELECTION, "year", 2014, 2016);
        expect(setYearOf(years, "added")).toMatchObject({ yearOf: "added", year: null });
        expect(setYearOf(years, "published")).toBe(years);
    });
});
