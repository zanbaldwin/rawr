// The summaries, which travel apart from the index: in buckets by work ID,
// each with a hash in the index. The device keeps the buckets it has, with
// each summary's search text worked out once, and asks only for the
// buckets whose hash changed. A first visit asks for all of them.

import type { SummariesPayload } from "@rawr/types/SummariesPayload";
import type { SummaryBucket } from "@rawr/types/SummaryBucket";
import { normalise } from "../catalogue/search";
import { summaryText } from "../catalogue/summary-text";
import type { Fetch } from "../fetch";
import type { Library } from "../library/library";
import { SUMMARY_BUCKETS } from "../library/library";
import type { Readable } from "../store";
import { createStore } from "../store";
import type { CacheStore } from "./cache";
import type { SyncState } from "./sync";

/** The wire `format` this module understands. */
const WIRE_FORMAT = 1;

/** One bucket as the device keeps it. */
export interface StoredBucket {
    bucket: number;
    hash: string;
    /** Work IDs, ascending. A work without a summary is not here. */
    ids: Uint32Array;
    /** Sanitised XHTML, parallel to `ids`. */
    html: string[];
    /** The plain text, normalised for search and padded with a space at each end (see `SearchFields`). */
    search: string[];
}

/** By bucket number; `undefined` for a bucket that the device does not have. */
export type SummaryBuckets = readonly (StoredBucket | undefined)[];

export function storedBucket({ bucket, hash, ids, summaries }: SummaryBucket): StoredBucket {
    return {
        bucket,
        hash,
        ids: Uint32Array.from(ids),
        html: summaries,
        search: summaries.map((html) => ` ${normalise(summaryText(html))} `),
    };
}

/** A `/summaries` response's bytes as buckets to keep, or `null` for a payload of another shape. */
export function bucketsFromBytes(bytes: Uint8Array): StoredBucket[] | null {
    let payload: unknown;
    try {
        payload = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return null;
    }
    return isPayload(payload) ? payload.buckets.map(storedBucket) : null;
}

function isPayload(value: unknown): value is SummariesPayload {
    if (typeof value !== "object" || value === null) return false;
    const { format, buckets } = value as Partial<SummariesPayload>;
    return (
        format === WIRE_FORMAT &&
        Array.isArray(buckets) &&
        buckets.every(
            (bucket) =>
                Number.isInteger(bucket.bucket) &&
                bucket.bucket >= 0 &&
                bucket.bucket < SUMMARY_BUCKETS &&
                typeof bucket.hash === "string" &&
                Array.isArray(bucket.ids) &&
                Array.isArray(bucket.summaries) &&
                bucket.ids.length === bucket.summaries.length,
        )
    );
}

export interface SummariesDeps {
    fetchImpl: Fetch;
    cache: Pick<CacheStore, "readSummaries" | "writeSummaries">;
    libraryStore: Readable<Library | null>;
    /** A check of the index that reached the server is the moment to ask again for buckets that failed. */
    syncStore: Readable<SyncState>;
    /** `bucketsFromBytes`, here or in a worker. */
    readBuckets: (bytes: Uint8Array) => Promise<StoredBucket[] | null>;
}

export interface Summaries {
    bucketsStore: Readable<SummaryBuckets>;
    /** Reads the kept buckets, then asks for the ones the library's hashes say are missing; or joins that while it
     * runs. */
    boot: () => Promise<void>;
}

export function createSummaries(deps: SummariesDeps): Summaries {
    const bucketsStore = createStore<SummaryBuckets>(Array.from({ length: SUMMARY_BUCKETS }, () => undefined));
    let kept: Promise<void> | null = null;
    let running: Promise<void> | null = null;
    let again = false;

    function readKept(): Promise<void> {
        kept ??= deps.cache
            .readSummaries()
            .catch(() => [])
            .then((stored) => {
                const next = [...bucketsStore.get()];
                for (const bucket of stored) next[bucket.bucket] = bucket;
                bucketsStore.set(next);
            });
        return kept;
    }

    /** The buckets whose hash in the library differs from the one kept. */
    function missing(): number[] {
        const library = deps.libraryStore.get();
        if (!library) return [];
        const buckets = bucketsStore.get();
        return library.summaryHashes.flatMap((hash, bucket) => (buckets[bucket]?.hash === hash ? [] : [bucket]));
    }

    async function fetchMissing(): Promise<void> {
        const wanted = missing();
        if (wanted.length === 0) return;
        const query = wanted.length === SUMMARY_BUCKETS ? "" : `?b=${wanted.join(",")}`;
        let bytes: Uint8Array;
        try {
            const response = await deps.fetchImpl(`/api/v1/summaries${query}`, { cache: "no-store" });
            if (!response.ok) return;
            bytes = new Uint8Array(await response.arrayBuffer());
        } catch {
            // Offline or cut off: the next check of the index that reaches the server asks again.
            return;
        }
        const arrived = await deps.readBuckets(bytes);
        if (!arrived) return;
        const next = [...bucketsStore.get()];
        for (const bucket of arrived) next[bucket.bucket] = bucket;
        bucketsStore.set(next);
        await deps.cache.writeSummaries(arrived).catch(() => {});
    }

    /** Coalesced: a change while a fetch runs asks once more when it ends. */
    function update(): Promise<void> {
        if (running) {
            again = true;
            return running;
        }
        running = (async () => {
            do {
                again = false;
                await readKept();
                await fetchMissing();
            } while (again);
        })().finally(() => {
            running = null;
        });
        return running;
    }

    deps.libraryStore.subscribe(() => void update());
    deps.syncStore.subscribe(() => {
        const { online, refreshing } = deps.syncStore.get();
        if (online && !refreshing && missing().length > 0) void update();
    });
    return { bucketsStore, boot: () => running ?? update() };
}
