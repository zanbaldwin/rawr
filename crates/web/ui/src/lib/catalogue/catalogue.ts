// Everything the catalogue derives from its inputs, built once per change.
// `prepareLibrary` holds what depends on the library alone, so that a new
// read or a new day rebuilds only the work states and four facets.

import type { Day } from "../days";
import { dayOfSeconds } from "../days";
import type { Library } from "../library/library";
import type { ReadSummary } from "../sync/reads";
import type { Facet, FacetKey, LibraryFacets } from "./facets";
import { buildLibraryFacets, buildStateFacets } from "./facets";
import type { SearchFields, TextOf } from "./search";
import { buildSearchFields } from "./search";
import type { WorkStates } from "./work-states";
import { buildWorkStates } from "./work-states";

export interface PreparedLibrary {
    library: Library;
    search: SearchFields;
    /** The day each row's newest version landed. */
    addedDays: Int32Array;
    facets: LibraryFacets;
    /** Work ID → row. */
    rows: ReadonlyMap<number, number>;
}

export function prepareLibrary(library: Library, textOf: TextOf): PreparedLibrary {
    const addedDays = Int32Array.from(library.added, dayOfSeconds);
    return {
        library,
        search: buildSearchFields(library, textOf),
        addedDays,
        facets: buildLibraryFacets(library, addedDays),
        rows: new Map(Array.from(library.id, (id, row) => [id, row])),
    };
}

export interface Catalogue extends Omit<PreparedLibrary, "facets"> {
    today: Day;
    states: WorkStates;
    facets: Readonly<Record<FacetKey, Facet>>;
}

/** `reads`: the read log summarised by work ID. */
export function buildCatalogue(
    prepared: PreparedLibrary,
    reads: ReadonlyMap<number, ReadSummary>,
    today: Day,
): Catalogue {
    const { library, addedDays } = prepared;
    const states = buildWorkStates(library, addedDays, reads, today);
    return {
        ...prepared,
        today,
        states,
        facets: { ...prepared.facets, ...buildStateFacets(library, addedDays, states, today) },
    };
}

/** A row mask with 1 for each of `ids` that the library holds. */
export function markRows(catalogue: Catalogue, ids: Iterable<number>): Uint8Array {
    const mask = new Uint8Array(catalogue.library.count);
    for (const id of ids) {
        const row = catalogue.rows.get(id);
        if (row !== undefined) mask[row] = 1;
    }
    return mask;
}
