import { describe, expect, it } from "vitest";
import { catalogueWith, TODAY } from "../catalogue/fixture";
import { countMatches } from "../catalogue/query";
import { isoToDays } from "../days";
import type { Tally } from "./health";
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
        expect(health.totals).toEqual({ works: 5, read: 1, versions: 10, fandoms: 2, authors: 2 });
        expect(health.churn.several).toBe(2);
    });

    it("gives each bar and row the catalogue state that shows the works it counts, hidden works included", () => {
        const tallies: Tally[] = [
            health.notices.all,
            health.stale.all,
            ...Object.values(health.watch),
            ...health.churn.bars,
            ...health.months,
            ...health.stale.years,
        ];
        for (const { count, state } of tallies) expect(countMatches(catalogue, state, hidden)).toBe(count);
    });

    it("counts the works added each month, from the first landing to this month, and the works held", () => {
        expect(health.months.map(({ count, held }) => [count, held])).toEqual([
            [1, 1],
            [0, 1],
            [2, 3],
            [1, 4],
            [1, 5],
        ]);
        expect(health.months[0]!.start).toBe(isoToDays("2024-06-01"));
        expect(health.watch.added.count).toBe(2);
        expect(health.watch.changed.count).toBe(1);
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

    it("puts the bytes of each work under its first fandom, largest first", () => {
        expect(health.storage.map(({ fandoms, bytes }) => [fandoms, bytes])).toEqual([
            [["Fandom One"], 3 * 5_000 * 6 + 9_000 * 6],
            [["Fandom Two"], 1_000 * 6],
        ]);
    });

    it("lists the newest possible deletion notices first", () => {
        expect(health.notices.newest.map((row) => catalogue.library.id[row])).toEqual([900_000_002, 900_000_004]);
        expect(health.notices.all.count).toBe(2);
    });
});
