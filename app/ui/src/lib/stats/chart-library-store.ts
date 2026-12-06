// The library as the charts count it, as a store. The columns are built
// once per catalogue, and the library's counts once per catalogue and set
// of hidden works, each when first asked for, so that a page without the
// charts does not pay for them.

import type { Catalogue } from "../catalogue/catalogue";
import { markRows } from "../catalogue/catalogue";
import type { Session } from "../queue/session";
import type { Readable } from "../store";
import type { ChartColumns } from "./charts";
import { buildChartColumns } from "./charts";
import type { ChartLibrary } from "./recount";
import { countLibrary } from "./recount";

export function createChartLibraryStore(
    catalogueStore: Readable<Catalogue | null>,
    sessionStore: Readable<Session>,
): Readable<ChartLibrary | null> {
    let built: { catalogue: Catalogue; columns: ChartColumns } | null = null;
    let counted: { columns: ChartColumns; hiddenIds: readonly number[]; library: ChartLibrary } | null = null;
    return {
        get: () => {
            const catalogue = catalogueStore.get();
            if (catalogue === null) return null;
            if (built?.catalogue !== catalogue) built = { catalogue, columns: buildChartColumns(catalogue) };
            const { columns } = built;
            const hiddenIds = sessionStore.get().hidden;
            if (counted?.columns !== columns || counted.hiddenIds !== hiddenIds) {
                counted = { columns, hiddenIds, library: countLibrary(columns, markRows(catalogue, hiddenIds)) };
            }
            return counted.library;
        },
        subscribe: (listener) => {
            const fromCatalogue = catalogueStore.subscribe(listener);
            const fromSession = sessionStore.subscribe(listener);
            return () => {
                fromCatalogue();
                fromSession();
            };
        },
    };
}
