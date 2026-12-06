// The catalogue as a store: rebuilt when the library, the read log or the
// day changes, never during a render. A new read or a new day keeps the
// prepared library and rebuilds only the cheap part.

import type { Day } from "../days";
import type { Library } from "../library/library";
import type { Readable } from "../store";
import { createStore } from "../store";
import type { ReadsState } from "../sync/reads";
import type { Catalogue, PreparedLibrary } from "./catalogue";
import { buildCatalogue, prepareLibrary } from "./catalogue";
import type { TextOf } from "./search";

export interface CatalogueInputs {
    libraryStore: Readable<Library | null>;
    readsStore: Readable<ReadsState>;
    todayStore: Readable<Day>;
    textOf: TextOf;
    /** Runs a build later, so that the page can paint first: preparing a large library takes a moment. */
    defer: (task: () => void) => void;
}

export function createCatalogueStore(inputs: CatalogueInputs): Readable<Catalogue | null> {
    const store = createStore<Catalogue | null>(null);
    let prepared: PreparedLibrary | null = null;
    let built: { library: Library | null; reads: ReadsState["byWork"] | null; today: Day | null } = {
        library: null,
        reads: null,
        today: null,
    };
    let scheduled = false;

    function build(): void {
        scheduled = false;
        const library = inputs.libraryStore.get();
        const reads = inputs.readsStore.get().byWork;
        const today = inputs.todayStore.get();
        if (library === built.library && reads === built.reads && today === built.today) return;
        built = { library, reads, today };
        if (library === null) {
            prepared = null;
            store.set(null);
            return;
        }
        if (prepared?.library !== library) prepared = prepareLibrary(library, inputs.textOf);
        store.set(buildCatalogue(prepared, reads, today));
    }

    function schedule(): void {
        if (scheduled) return;
        scheduled = true;
        inputs.defer(build);
    }

    inputs.libraryStore.subscribe(schedule);
    inputs.readsStore.subscribe(schedule);
    inputs.todayStore.subscribe(schedule);
    schedule();
    return { get: store.get, subscribe: store.subscribe };
}
