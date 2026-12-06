import { describe, expect, it } from "vitest";
import { catalogueWith, TODAY } from "../catalogue/fixture";
import type { Session } from "../queue/session";
import { EMPTY_SESSION } from "../queue/session";
import { createStore } from "../store";
import { createChartLibraryStore } from "./chart-library-store";
import { buildChartColumns } from "./charts";
import { countLibrary, recount } from "./recount";
import type { ChartSelection } from "./selection";
import { NO_CHART_SELECTION, pressBin, pressPick } from "./selection";

// Ratings: General 0, Teen 1, Explicit 3. Fandoms: Fandom One 0, Fandom Two 1.
const catalogue = catalogueWith([
    { id: 900_000_000, words: 300, rating: 0, fandoms: [0] },
    { id: 900_000_001, words: 7_000, rating: 0, fandoms: [0, 1] },
    { id: 900_000_002, words: 7_500, rating: 1, fandoms: [1] },
    { id: 900_000_003, words: 60_000, rating: 1, fandoms: [1], complete: false, updated: TODAY - 10 },
    { id: 900_000_004, words: 250_000, rating: 3, fandoms: [0] },
]);
const columns = buildChartColumns(catalogue);
const everything = countLibrary(columns, new Uint8Array(5));
const general = pressPick(NO_CHART_SELECTION, "rating", columns.picks.rating.bins[0]!);

function counts(selection: ChartSelection, library = everything) {
    const result = recount(library, selection);
    return {
        matched: result.matched,
        length: Array.from(result.length),
        rating: Array.from(result.picks.rating),
        fandom: Array.from(result.picks.fandom),
        status: Array.from(result.picks.status),
    };
}

describe("the library's counts", () => {
    it("count each work in its bins, and a crossover in each of its fandoms", () => {
        expect(everything.visible).toBe(5);
        expect(Array.from(everything.length)).toEqual([1, 0, 0, 0, 2, 0, 0, 1, 0, 1]);
        expect(Array.from(everything.picks.fandom)).toEqual([3, 3]);
        expect(Array.from(everything.picks.status)).toEqual([4, 1, 0]);
    });

    it("leave hidden works out", () => {
        const library = countLibrary(columns, Uint8Array.from([0, 1, 0, 0, 0]));
        expect(library.visible).toBe(4);
        expect(Array.from(library.picks.fandom)).toEqual([2, 2]);
    });

    it("are counted again only when the catalogue or the hidden works change", () => {
        const catalogueStore = createStore(catalogue);
        const sessionStore = createStore<Session>(EMPTY_SESSION);
        const store = createChartLibraryStore(catalogueStore, sessionStore);
        const first = store.get();
        sessionStore.set({ ...EMPTY_SESSION, queue: [900_000_002] });
        expect(store.get()).toBe(first);
        sessionStore.set({ ...EMPTY_SESSION, hidden: [900_000_001] });
        expect(store.get()).not.toBe(first);
        expect(store.get()?.columns).toBe(first?.columns);
        expect(store.get()?.visible).toBe(4);
    });
});

describe("recount", () => {
    it("counts every work with nothing chosen", () => {
        expect(counts(NO_CHART_SELECTION)).toMatchObject({ matched: 5, length: Array.from(everything.length) });
    });

    it("filters the other charts by a choice, but not the chart it was made in", () => {
        expect(counts(general)).toMatchObject({
            matched: 2,
            rating: [2, 2, 0, 1, 0, 0],
            length: [1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
            fandom: [2, 1],
        });
    });

    it("counts each chart under the choices of all the others", () => {
        // General, and 5k to 10k words: only the crossover matches both.
        const both = pressBin(general, "length", 4, false);
        expect(counts(both)).toMatchObject({
            matched: 1,
            rating: [1, 1, 0, 0, 0, 0],
            length: [1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
            status: [1, 0, 0],
        });
    });

    it("leaves hidden works out of the matches", () => {
        const library = countLibrary(columns, Uint8Array.from([0, 1, 0, 0, 0]));
        expect(counts(general, library)).toMatchObject({ matched: 1, fandom: [1, 0] });
    });
});
