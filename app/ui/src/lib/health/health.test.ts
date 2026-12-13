import { describe, expect, it } from "vitest";
import { buildCatalogue, prepareLibrary } from "../catalogue/catalogue";
import { catalogueWith, TODAY } from "../catalogue/fixture";
import { countMatches } from "../catalogue/query";
import { isoToDays } from "../days";
import { decode } from "../library/decode";
import { indexWith } from "../library/fixture";
import { PRE_AO3 } from "../stats/years";
import type { FandomMeasure, Tally } from "./health";
import { buildHealth } from "./health";

const DAY_S = 86_400;
const at = (iso: string) => isoToDays(iso) * DAY_S;

/** TODAY is 2024-10-04: stale means no update since 2022-10-05. */
const catalogue = catalogueWith(
    [
        { id: 900_000_001, added: at("2024-10-01"), versions: 2, fandoms: [1], words: 1_000 },
        { id: 900_000_002, added: at("2024-09-20"), complete: false, updated: isoToDays("2024-09-01"), notice: true },
        { id: 900_000_003, added: at("2024-08-02"), complete: false, updated: isoToDays("2021-03-01"), versions: 5 },
        { id: 900_000_004, added: at("2024-08-01"), complete: false, updated: isoToDays("2019-06-01"), notice: true },
        { id: 900_000_005, added: at("2024-06-15"), fandoms: [0, 1], words: 9_000 },
    ],
    new Map([[900_000_005, { full: 1, updates: 0, last: TODAY - 3 }]]),
);
const health = buildHealth(catalogue);
/** A hidden work: Health counts it, and its states show it. */
const hidden = Uint8Array.from([1, 0, 0, 0, 0]);

describe("health", () => {
    it("counts the whole archive", () => {
        expect(health.totals).toEqual({ works: 5, read: 1, versions: 10, words: 25_000, fandoms: 2, authors: 2 });
        expect(health.churn.several).toBe(2);
    });

    it("gives each bar and row the catalogue state that shows the works it counts, hidden works included", () => {
        const tallies: Tally[] = [
            health.notices.all,
            health.stale.all,
            ...Object.values(health.watch),
            ...health.churn.bars,
            ...health.stale.years,
        ];
        for (const { count, state } of tallies) expect(countMatches(catalogue, state, hidden)).toBe(count);
    });

    it("counts stale works in progress by the year of their last update, up to the last year one can have", () => {
        expect(health.stale.since).toBe(isoToDays("2022-10-05"));
        expect(health.stale.all.count).toBe(2);
        expect(health.stale.years.map(({ year, count }) => [year, count])).toEqual([
            [2019, 1],
            [2020, 0],
            [2021, 1],
            [2022, 0],
        ]);
    });

    it("gives a stale work last updated before AO3 opened the first bar", () => {
        const old = catalogueWith([
            { id: 900_000_001, complete: false, published: isoToDays("1999-01-01"), updated: isoToDays("2001-06-01") },
            { id: 900_000_002, complete: false, published: isoToDays("2008-11-01"), updated: isoToDays("2008-11-01") },
            { id: 900_000_003, complete: false, published: isoToDays("2010-02-01"), updated: isoToDays("2010-02-01") },
        ]);
        const { years } = buildHealth(old).stale;
        expect(years.slice(0, 4).map(({ year, count }) => [year, count])).toEqual([
            [PRE_AO3, 1],
            [2008, 1],
            [2009, 0],
            [2010, 1],
        ]);
        for (const { count, state } of years) expect(countMatches(old, state, new Uint8Array(3))).toBe(count);
    });

    it("adds up each work under its first fandom, largest first", () => {
        const rows = (measure: FandomMeasure) =>
            health.byFandom[measure].map(({ fandoms, amount }) => [fandoms, amount]);
        expect(rows("works")).toEqual([
            [["Fandom One"], 4],
            [["Fandom Two"], 1],
        ]);
        expect(rows("words")).toEqual([
            [["Fandom One"], 3 * 5_000 + 9_000],
            [["Fandom Two"], 1_000],
        ]);
        expect(rows("chapters")).toEqual([
            [["Fandom One"], 4],
            [["Fandom Two"], 1],
        ]);
        expect(rows("storage")).toEqual([
            [["Fandom One"], 3 * 5_000 * 6 + 9_000 * 6],
            [["Fandom Two"], 1_000 * 6],
        ]);
    });

    it("counts each tag once in a fandom, however many of its works have it", () => {
        const tagged = buildHealth(
            catalogueWith([
                { id: 1, fandoms: [0], tags: [0, 1] },
                { id: 2, fandoms: [0], tags: [1, 2] },
                { id: 3, fandoms: [1, 0], tags: [0] },
            ]),
        );
        expect(tagged.byFandom.tags.map(({ fandoms, amount }) => [fandoms, amount])).toEqual([
            [["Fandom One"], 3],
            [["Fandom Two"], 1],
        ]);
    });

    it("gives the fandoms past the ninth one row, which counts the different tags they share once", () => {
        const fandoms = Array.from({ length: 12 }, (_, fandom) => `Fandom ${fandom}`);
        // Fandoms 0 to 8: two works each, with three tags. 9 and 10: one work with tag 0. 11: one work with tag 1.
        const tagsOf = (fandom: number) => (fandom < 9 ? [0, 1, 2] : fandom < 11 ? [0] : [1]);
        const works = fandoms.flatMap((_, fandom) =>
            Array.from({ length: fandom < 9 ? 2 : 1 }, () => ({ fandoms: [fandom], tags: tagsOf(fandom) })),
        );
        const index = indexWith(works);
        const library = decode({ ...index, dict: { ...index.dict, fandoms } });
        const many = buildHealth(
            buildCatalogue(
                prepareLibrary(library, (html) => html),
                new Map(),
                TODAY,
            ),
        );
        const last = (measure: FandomMeasure) => many.byFandom[measure].at(-1)!;
        expect(many.byFandom.works).toHaveLength(10);
        expect(last("works")).toMatchObject({ fandoms: ["Fandom 9", "Fandom 10", "Fandom 11"], amount: 3 });
        expect(last("tags")).toMatchObject({ fandoms: ["Fandom 9", "Fandom 10", "Fandom 11"], amount: 2 });
    });

    it("lists the newest possible deletion notices first", () => {
        expect(health.notices.newest.map((row) => catalogue.library.id[row])).toEqual([900_000_002, 900_000_004]);
        expect(health.notices.all.count).toBe(2);
    });
});
