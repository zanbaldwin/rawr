// The persistence port for sync: the decoded Library with its sync
// bookkeeping, and the read log with its ETag. The browser adapter is in
// `platform/indexeddb.ts`; the memory cache is its fallback and the tests'.

import type { ReadLogDto } from "@rawr/types/ReadLogDto";
import type { Library } from "../library/library";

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
    clear: () => Promise<void>;
}

export function createMemoryCache(): CacheStore {
    let stored: { library: Library; meta: CachedMeta } | null = null;
    let reads: CachedReads | null = null;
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
        clear() {
            stored = null;
            reads = null;
            return Promise.resolve();
        },
    };
}
