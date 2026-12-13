import { describe, expect, it } from "vitest";
import type { Day } from "../days";
import { decode } from "../library/decode";
import { indexWith } from "../library/fixture";
import type { Library } from "../library/library";
import { createStore } from "../store";
import type { ReadsState } from "../sync/reads";
import type { SummaryBuckets } from "../sync/summaries";
import { createCatalogueStore } from "./catalogue-store";
import { TODAY } from "./fixture";

function setUp() {
    const libraryStore = createStore<Library | null>(null);
    const readsStore = createStore<ReadsState>({ log: null, byWork: new Map(), etag: null, error: null });
    const todayStore = createStore<Day>(TODAY);
    const tasks: (() => void)[] = [];
    const catalogueStore = createCatalogueStore({
        libraryStore,
        readsStore,
        todayStore,
        bucketsStore: createStore<SummaryBuckets>([]),
        defer: (task) => tasks.push(task),
    });
    const runDeferred = () => {
        for (const task of tasks.splice(0)) task();
    };
    return { libraryStore, readsStore, todayStore, catalogueStore, runDeferred };
}

describe("catalogue store", () => {
    it("builds once the library arrives, after the deferred task runs", () => {
        const { libraryStore, catalogueStore, runDeferred } = setUp();
        runDeferred();
        expect(catalogueStore.get()).toBeNull();
        libraryStore.set(decode(indexWith([{}, {}])));
        expect(catalogueStore.get()).toBeNull();
        runDeferred();
        expect(catalogueStore.get()?.library.count).toBe(2);
    });

    it("keeps the prepared library across a new read and a new day", () => {
        const { libraryStore, readsStore, todayStore, catalogueStore, runDeferred } = setUp();
        const library = decode(indexWith([{ added: (TODAY - 1) * 86_400 }]));
        libraryStore.set(library);
        runDeferred();
        const first = catalogueStore.get()!;
        readsStore.patch({ byWork: new Map([[library.id[0]!, { full: 1, updates: 0, last: TODAY }]]) });
        todayStore.set(TODAY + 1);
        runDeferred();
        const next = catalogueStore.get()!;
        expect(next).not.toBe(first);
        expect(next.search).toBe(first.search);
        expect(next.today).toBe(TODAY + 1);
        expect(next.states.read[0]).toBe(1);
    });

    it("does not rebuild when nothing it reads has changed", () => {
        const { libraryStore, readsStore, catalogueStore, runDeferred } = setUp();
        libraryStore.set(decode(indexWith([{}])));
        runDeferred();
        const first = catalogueStore.get();
        readsStore.patch({ error: { kind: "offline" } });
        runDeferred();
        expect(catalogueStore.get()).toBe(first);
    });
});
