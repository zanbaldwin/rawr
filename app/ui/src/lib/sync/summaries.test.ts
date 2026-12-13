import { describe, expect, it } from "vitest";
import { catalogueOf } from "../catalogue/fixture";
import { decode } from "../library/decode";
import { indexWith, summaryBucketsOf, syntheticSummaries } from "../library/fixture";
import type { Library } from "../library/library";
import { createStore } from "../store";
import { createMemoryCache } from "./cache";
import type { StoredBucket } from "./summaries";
import { bucketsFromBytes, createSummaries, storedBucket } from "./summaries";
import type { SyncState } from "./sync";

// Work 900,000,000 is in bucket 0, 900,000,001 in bucket 1, and so on.
const works = [{ summary: "<p>First</p>" }, { summary: null }, { summary: "<p>Third &amp; last</p>" }];
const wire = summaryBucketsOf(syntheticSummaries(works));

function setUp(responses: (() => Promise<Response>)[]) {
    const urls: string[] = [];
    const cache = createMemoryCache();
    const libraryStore = createStore<Library | null>(null);
    const syncStore = createStore({ online: false, refreshing: false } as SyncState);
    const summaries = createSummaries({
        fetchImpl: (url) => {
            urls.push(String(url));
            return responses.shift()?.() ?? Promise.reject(new TypeError("no response queued"));
        },
        cache,
        libraryStore,
        syncStore,
        readBuckets: (bytes) => Promise.resolve(bucketsFromBytes(bytes)),
    });
    return { urls, cache, libraryStore, syncStore, summaries };
}

const answering = (buckets: typeof wire) => () =>
    Promise.resolve(new Response(JSON.stringify({ format: 1, buckets }), { status: 200 }));

describe("summaries", () => {
    it("asks once for every bucket on a first visit, and keeps them with their search text", async () => {
        const { urls, cache, libraryStore, summaries } = setUp([answering(wire)]);
        await summaries.boot();
        libraryStore.set(decode(indexWith(works)));
        await summaries.boot();
        expect(urls).toEqual(["/api/v1/summaries"]);
        const third = summaries.bucketsStore.get()[900_000_002 % 256]!;
        expect(third.html).toEqual(["<p>Third &amp; last</p>"]);
        expect(third.search).toEqual(["  third last  "]);
        expect(await cache.readSummaries()).toHaveLength(256);
    });

    it("asks only for the buckets whose hash changed", async () => {
        const { urls, cache, libraryStore, summaries } = setUp([answering([wire[0]!])]);
        const kept: StoredBucket[] = wire.map(storedBucket);
        kept[0] = { ...kept[0]!, hash: "older" };
        await cache.writeSummaries(kept);
        libraryStore.set(decode(indexWith(works)));
        await summaries.boot();
        expect(urls).toEqual(["/api/v1/summaries?b=0"]);
        expect(summaries.bucketsStore.get()[0]!.hash).toBe(wire[0]!.hash);
    });

    it("asks again after a failure once a check of the index reaches the server", async () => {
        const { urls, libraryStore, syncStore, summaries } = setUp([
            () => Promise.reject(new TypeError("offline")),
            answering(wire),
        ]);
        libraryStore.set(decode(indexWith(works)));
        await summaries.boot();
        expect(summaries.bucketsStore.get()[0]).toBeUndefined();
        syncStore.patch({ online: true });
        await summaries.boot();
        expect(urls).toHaveLength(2);
        expect(summaries.bucketsStore.get()[0]?.hash).toBe(wire[0]!.hash);
    });

    it("ignores a payload of another shape", async () => {
        const { libraryStore, summaries } = setUp([
            () => Promise.resolve(new Response(JSON.stringify({ format: 2, buckets: [] }), { status: 200 })),
        ]);
        libraryStore.set(decode(indexWith(works)));
        await summaries.boot();
        expect(summaries.bucketsStore.get().every((bucket) => bucket === undefined)).toBe(true);
    });
});

describe("summaries in the catalogue", () => {
    it("tells a summary that has not arrived from a work that has none", () => {
        const library = decode(indexWith(works));
        const buckets = Array.from({ length: 256 }, (_, bucket) =>
            bucket === 2 ? undefined : storedBucket(wire[bucket]!),
        );
        const { summaries, search } = catalogueOf(library, buckets);
        expect(summaries).toEqual(["<p>First</p>", null, undefined]);
        expect(search.summary[0]).toBe("  first  ");
    });
});
