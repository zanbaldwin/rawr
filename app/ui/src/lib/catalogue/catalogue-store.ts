// The catalogue as a store: rebuilt when the library, the read log, the
// day or the summaries change, never during a render. A new read, a new
// day or new summaries keep the prepared library and rebuild only the
// cheap part.

import type { Day } from "../days";
import type { Library } from "../library/library";
import type { Readable } from "../store";
import { createStore } from "../store";
import type { ReadsState } from "../sync/reads";
import type { SummaryBuckets } from "../sync/summaries";
import type { Catalogue, PreparedLibrary, WithSummaries } from "./catalogue";
import { buildCatalogue, prepareLibrary, summariesOf } from "./catalogue";

interface CatalogueInputs {
    libraryStore: Readable<Library | null>;
    readsStore: Readable<ReadsState>;
    todayStore: Readable<Day>;
    bucketsStore: Readable<SummaryBuckets>;
    /** Runs a build later, so that the page can paint first: preparing a large library takes a moment. */
    defer: (task: () => void) => void;
}

export function createCatalogueStore(inputs: CatalogueInputs): Readable<Catalogue | null> {
    const store = createStore<Catalogue | null>(null);
    let prepared: PreparedLibrary | null = null;
    let withSummaries: WithSummaries | null = null;
    let built: {
        library: Library | null;
        reads: ReadsState["byWork"] | null;
        today: Day | null;
        buckets: SummaryBuckets | null;
    } = { library: null, reads: null, today: null, buckets: null };
    let scheduled = false;

    function build(): void {
        scheduled = false;
        const library = inputs.libraryStore.get();
        const reads = inputs.readsStore.get().byWork;
        const today = inputs.todayStore.get();
        const buckets = inputs.bucketsStore.get();
        const same =
            library === built.library && reads === built.reads && today === built.today && buckets === built.buckets;
        if (same) return;
        if (library === null) {
            built = { library, reads, today, buckets };
            prepared = null;
            store.set(null);
            return;
        }
        if (prepared?.library !== library) {
            prepared = prepareLibrary(library);
            withSummaries = null;
        }
        if (withSummaries === null || buckets !== built.buckets) withSummaries = summariesOf(prepared, buckets);
        built = { library, reads, today, buckets };
        store.set(buildCatalogue(prepared, reads, today, withSummaries));
    }

    function schedule(): void {
        if (scheduled) return;
        scheduled = true;
        inputs.defer(build);
    }

    inputs.libraryStore.subscribe(schedule);
    inputs.readsStore.subscribe(schedule);
    inputs.todayStore.subscribe(schedule);
    inputs.bucketsStore.subscribe(schedule);
    schedule();
    return { get: store.get, subscribe: store.subscribe };
}
