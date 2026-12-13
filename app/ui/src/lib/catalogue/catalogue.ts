// Everything the catalogue derives from its inputs, built once per change.
// `prepareLibrary` holds what depends on the library alone, so that a new
// read or a new day rebuilds only the work states and four facets.

import type { Day } from "../days";
import { dayOfSeconds } from "../days";
import type { Library } from "../library/library";
import { SUMMARY_BUCKETS } from "../library/library";
import type { ReadSummary } from "../sync/reads";
import type { SummaryBuckets } from "../sync/summaries";
import type { Facet, FacetKey, LibraryFacets } from "./facets";
import { buildLibraryFacets, buildStateFacets } from "./facets";
import type { LibraryFields, SearchFields } from "./search";
import { buildSearchFields } from "./search";
import type { WorkStates } from "./work-states";
import { buildWorkStates } from "./work-states";

export interface PreparedLibrary {
    library: Library;
    search: LibraryFields;
    /** The day each row's newest version landed. */
    addedDays: Int32Array;
    facets: LibraryFacets;
    /** Work ID → row. */
    rows: ReadonlyMap<number, number>;
}

export function prepareLibrary(library: Library): PreparedLibrary {
    const addedDays = Int32Array.from(library.added, dayOfSeconds);
    return {
        library,
        search: buildSearchFields(library),
        addedDays,
        facets: buildLibraryFacets(library, addedDays),
        rows: new Map(Array.from(library.id, (id, row) => [id, row])),
    };
}

export interface Catalogue extends Omit<PreparedLibrary, "facets" | "search"> {
    search: SearchFields;
    /** By row: the summary's sanitised XHTML; `null` for a work without one, `undefined` while its bucket has not
     * arrived. */
    summaries: readonly (string | null | undefined)[];
    today: Day;
    states: WorkStates;
    facets: Readonly<Record<FacetKey, Facet>>;
}

/** The search fields and summaries by row, once the summary buckets are known. */
export type WithSummaries = Pick<Catalogue, "search" | "summaries">;

/** `reads`: the read log summarised by work ID. `withSummaries`: from `summariesOf`, kept while the library and the
 * buckets stay, so that a new read keeps the search fields and their last search. */
export function buildCatalogue(
    prepared: PreparedLibrary,
    reads: ReadonlyMap<number, ReadSummary>,
    today: Day,
    withSummaries: WithSummaries,
): Catalogue {
    const { library, addedDays } = prepared;
    const states = buildWorkStates(library, addedDays, reads, today);
    return {
        ...prepared,
        ...withSummaries,
        today,
        states,
        facets: { ...prepared.facets, ...buildStateFacets(library, addedDays, states, today) },
    };
}

/** `buckets`: the summary buckets the device has. */
export function summariesOf(
    { library, rows, search: fields }: PreparedLibrary,
    buckets: SummaryBuckets,
): WithSummaries {
    const html = Array.from(library.id, (id): string | null | undefined =>
        buckets[id % SUMMARY_BUCKETS] ? null : undefined,
    );
    const search = Array.from<string>({ length: library.count }).fill(" ");
    for (const bucket of buckets) {
        if (!bucket) continue;
        bucket.ids.forEach((id, at) => {
            const row = rows.get(id);
            if (row === undefined) return;
            html[row] = bucket.html[at]!;
            search[row] = bucket.search[at]!;
        });
    }
    return { search: { ...fields, summary: search }, summaries: html };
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
