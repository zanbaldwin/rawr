// The persistence port for sync: the decoded Library with its sync
// bookkeeping, the read log with its ETag, and the summary buckets. The
// browser adapter is in `platform/indexeddb.ts`; the memory cache is its
// fallback and the tests'.

import type { ReadLogDto } from "@rawr/types/ReadLogDto";
import type { Library } from "../library/library";
import type { StoredBucket } from "./summaries";

export interface CachedMeta {
    schema: number;
    etag: string;
    /** Unix seconds of the last 200 (data actually replaced). */
    fetchedAt: number;
    /** Unix seconds of the last successful check (200 or 304). */
    checkedAt: number;
}

export interface CachedReads {
    schema: number;
    etag: string;
    log: ReadLogDto;
}

export interface CacheStore {
    read: () => Promise<{ library: Library; meta: CachedMeta } | null>;
    write: (library: Library, meta: CachedMeta) => Promise<void>;
    writeMeta: (meta: CachedMeta) => Promise<void>;
    readReads: () => Promise<CachedReads | null>;
    writeReads: (reads: CachedReads) => Promise<void>;
    readSummaries: () => Promise<StoredBucket[]>;
    /** Replaces these buckets and keeps the others. */
    writeSummaries: (buckets: readonly StoredBucket[]) => Promise<void>;
    clear: () => Promise<void>;
}

export function createMemoryCache(): CacheStore {
    let stored: { library: Library; meta: CachedMeta } | null = null;
    let reads: CachedReads | null = null;
    const summaries = new Map<number, StoredBucket>();
    return {
        read: () => Promise.resolve(stored),
        write(library, meta) {
            stored = { library, meta };
            return Promise.resolve();
        },
        writeMeta(meta) {
            if (stored) stored = { ...stored, meta };
            return Promise.resolve();
        },
        readReads: () => Promise.resolve(reads),
        writeReads(next) {
            reads = next;
            return Promise.resolve();
        },
        readSummaries: () => Promise.resolve([...summaries.values()]),
        writeSummaries(buckets) {
            for (const bucket of buckets) summaries.set(bucket.bucket, bucket);
            return Promise.resolve();
        },
        clear() {
            stored = null;
            reads = null;
            summaries.clear();
            return Promise.resolve();
        },
    };
}
