// The cache adapter: records in one IndexedDB object store ('index' — the
// *decoded* Library, typed arrays structured-clone near-memcpy; 'meta' —
// sync bookkeeping; 'reads' — the read log and its ETag; 'summary/NNN' —
// one per summary bucket, so that new summaries rewrite only their
// buckets). Falls back to memory-only when IndexedDB won't open, so the app
// degrades to "always first-run" rather than a white screen.
//
// The entire IndexedDB surface is a few gets and puts, which is why the
// promise wrappers are hand-written and not a dependency. Every request is
// issued synchronously within its transaction — the auto-close footgun
// cannot fire.

import type { Library } from "../library/library";
import type { CachedMeta, CachedReads, CacheStore } from "../sync/cache";
import { createMemoryCache } from "../sync/cache";
import type { StoredBucket } from "../sync/summaries";

const DB_NAME = "rawr";
const DB_VERSION = 1;
const STORE = "kv";

const INDEX_KEY = "index";
const META_KEY = "meta";
const READS_KEY = "reads";
const SUMMARY_PREFIX = "summary/";
const SUMMARY_KEYS = IDBKeyRange.bound(SUMMARY_PREFIX, `${SUMMARY_PREFIX}\uffff`);

export function createCache(): CacheStore {
    const backend: Promise<CacheStore> = openDb().then(
        (db) => idbBacked(db),
        () => createMemoryCache(),
    );
    return {
        read: () => backend.then((b) => b.read()),
        write: (library, meta) => backend.then((b) => b.write(library, meta)),
        writeMeta: (meta) => backend.then((b) => b.writeMeta(meta)),
        readReads: () => backend.then((b) => b.readReads()),
        writeReads: (reads) => backend.then((b) => b.writeReads(reads)),
        readSummaries: () => backend.then((b) => b.readSummaries()),
        writeSummaries: (buckets) => backend.then((b) => b.writeSummaries(buckets)),
        clear: () => backend.then((b) => b.clear()),
    };
}

function idbBacked(db: IDBDatabase): CacheStore {
    return {
        async read() {
            const [library, meta] = await Promise.all([kvGet<Library>(db, INDEX_KEY), kvGet<CachedMeta>(db, META_KEY)]);
            if (!library || !meta) return null;
            return { library, meta };
        },
        async write(library, meta) {
            // Two puts, not atomic — acceptable: a torn write is caught by the
            // schema/etag checks and simply refetched.
            await kvPut(db, INDEX_KEY, library);
            await kvPut(db, META_KEY, meta);
        },
        async writeMeta(meta) {
            await kvPut(db, META_KEY, meta);
        },
        async readReads() {
            return (await kvGet<CachedReads>(db, READS_KEY)) ?? null;
        },
        async writeReads(reads) {
            await kvPut(db, READS_KEY, reads);
        },
        readSummaries() {
            return new Promise((resolve, reject) => {
                const request = db.transaction(STORE, "readonly").objectStore(STORE).getAll(SUMMARY_KEYS);
                request.onsuccess = () => resolve(request.result as StoredBucket[]);
                request.onerror = () => reject(request.error ?? new Error("indexeddb getAll failed"));
            });
        },
        writeSummaries(buckets) {
            return new Promise((resolve, reject) => {
                const tx = db.transaction(STORE, "readwrite");
                const store = tx.objectStore(STORE);
                for (const bucket of buckets) {
                    store.put(bucket, `${SUMMARY_PREFIX}${String(bucket.bucket).padStart(3, "0")}`);
                }
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error ?? new Error("indexeddb put failed"));
                tx.onabort = () => reject(tx.error ?? new Error("indexeddb put aborted"));
            });
        },
        async clear() {
            db.close();
            await deleteDb();
        },
    };
}

/** Safari has been seen hanging `indexedDB.open` after a crashed tab;
 * the race means the app degrades to memory-only instead of a white
 * screen. */
function openDb(timeoutMs = 3000): Promise<IDBDatabase> {
    const open = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(STORE);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("indexeddb open failed"));
        request.onblocked = () => reject(new Error("indexeddb open blocked"));
    });
    const timeout = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("indexeddb open timed out")), timeoutMs);
    });
    return Promise.race([open, timeout]);
}

function kvGet<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
        const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
        request.onsuccess = () => resolve(request.result as T | undefined);
        request.onerror = () => reject(request.error ?? new Error("indexeddb get failed"));
    });
}

function kvPut(db: IDBDatabase, key: string, value: unknown): Promise<void> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("indexeddb put failed"));
        tx.onabort = () => reject(tx.error ?? new Error("indexeddb put aborted"));
    });
}

function deleteDb(): Promise<void> {
    return new Promise((resolve) => {
        const request = indexedDB.deleteDatabase(DB_NAME);
        request.onsuccess = () => resolve();
        // Deletion failing is not worth blocking "clear cache" over.
        request.onerror = () => resolve();
        request.onblocked = () => resolve();
    });
}
