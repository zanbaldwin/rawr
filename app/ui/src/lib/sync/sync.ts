// The sync engine. Dependencies arrive as parameters (never module
// imports), which is what keeps this DOM-free and testable.
//
// States: booting → (cached? ready : loading) → ready | failed, with
// ready → refreshing → ready for revalidation. `ready` is the only state
// with data, and **the index is never discarded on a failed refresh** —
// `online`, `error` and age are attributes of ready, not separate states.

import type { ApiFailure } from "../api/client";
import type { Fetch } from "../fetch";
import { DecodeError, SCHEMA } from "../library/decode";
import type { Library } from "../library/library";
import type { Store } from "../store";
import { createStore } from "../store";
import type { CacheStore } from "./cache";

export interface SyncState {
    status: "booting" | "loading" | "ready" | "failed";
    refreshing: boolean;
    /** Derived from the last request outcome — never `navigator.onLine`. */
    online: boolean;
    etag: string | null;
    fetchedAt: number | null;
    checkedAt: number | null;
    /** Download progress: decompressed bytes so far / X-Index-Length. */
    received: number;
    total: number | null;
    error: ApiFailure | null;
}

/** `checking`: not asked yet on this visit, or asking now. `offline`: the last request did not reach the server. */
export type ServerState = "reachable" | "checking" | "offline";

export function serverState({ online, refreshing, status }: SyncState): ServerState {
    if (online) return "reachable";
    return refreshing || status === "booting" ? "checking" : "offline";
}

const INITIAL: SyncState = {
    status: "booting",
    refreshing: false,
    online: false,
    etag: null,
    fetchedAt: null,
    checkedAt: null,
    received: 0,
    total: null,
    error: null,
};

export interface SyncDeps {
    fetchImpl: Fetch;
    cache: CacheStore;
    /** Milliseconds, injectable for tests. */
    now: () => number;
    /** A signal that aborts after `ms` milliseconds. */
    timeout: (ms: number) => AbortSignal;
    /** The index's bytes as a library: `decodeBytes`, here or in a worker. Rejects with `SyntaxError` or
     * `DecodeError` on a bad payload. */
    decodeIndex: (bytes: Uint8Array) => Promise<Library>;
}

interface RevalidateOptions {
    /** Ask even within the staleness window. */
    force?: boolean;
    /** Ask the server to rebuild the index even when its change detection sees no change. */
    rebuild?: boolean;
}

export interface Sync {
    syncStore: Store<SyncState>;
    libraryStore: Store<Library | null>;
    boot: () => Promise<void>;
    /** Coalesced; respects the staleness window unless forced. */
    revalidate: (opts?: RevalidateOptions) => Promise<void>;
    /** The manual button: bypasses the window AND the server's tier-1
     * change detection (`?refresh=1`). */
    refresh: () => Promise<void>;
    /** Abort any in-flight request (app going to background). */
    abort: () => void;
    clear: () => Promise<void>;
}

/** Don't re-check within a minute: iOS fires visibilitychange repeatedly
 * while the user scrubs the app switcher. */
const MIN_INTERVAL_S = 60;
/** Revalidation with cached data waits 8 s for the server to answer; a
 * first-run download gets no timeout. The body has none either: reading
 * it waits on the main thread, which can be busy for longer than that on
 * a phone while it prepares the cached library. */
const REVALIDATE_TIMEOUT_MS = 8_000;

export function createSync(deps: SyncDeps): Sync {
    const syncStore = createStore<SyncState>(INITIAL);
    const libraryStore = createStore<Library | null>(null);
    let inFlight: Promise<void> | null = null;
    let controller: AbortController | null = null;

    async function boot(): Promise<void> {
        const cached = await deps.cache.read().catch(() => null);
        if (cached && cached.library.schema === SCHEMA) {
            libraryStore.set(cached.library);
            syncStore.patch({
                status: "ready",
                etag: cached.meta.etag,
                fetchedAt: cached.meta.fetchedAt,
                checkedAt: cached.meta.checkedAt,
            });
        } else {
            // Missing or schema-bumped cache: refetch is the migration strategy.
            syncStore.patch({ status: "loading" });
        }
        // Un-awaited: first paint happens off the cache, revalidation races on.
        void revalidate({ force: true });
    }

    function revalidate(opts: RevalidateOptions = {}): Promise<void> {
        if (inFlight) return inFlight;
        const state = syncStore.get();
        const fresh = state.checkedAt !== null && deps.now() / 1000 - state.checkedAt < MIN_INTERVAL_S;
        if (!opts.force && fresh) return Promise.resolve();
        inFlight = doSync(Boolean(opts.rebuild)).finally(() => {
            inFlight = null;
        });
        return inFlight;
    }

    async function doSync(rebuild: boolean): Promise<void> {
        const request = new AbortController();
        controller = request;
        const hasData = libraryStore.get() !== null;
        const etag = syncStore.get().etag;
        const headers: Record<string, string> = {};
        if (hasData && etag) headers["If-None-Match"] = etag;
        syncStore.patch({ refreshing: true, received: 0, total: null });
        let answered = false;
        if (hasData) {
            deps.timeout(REVALIDATE_TIMEOUT_MS).addEventListener("abort", () => {
                if (!answered) request.abort();
            });
        }
        try {
            const response = await deps.fetchImpl(rebuild ? "/api/v1/index?refresh=1" : "/api/v1/index", {
                headers,
                // no-store stops the HTTP cache handing back an opaque 200 that
                // would silently break age tracking.
                cache: "no-store",
                signal: request.signal,
            });
            answered = true;
            const nowS = Math.round(deps.now() / 1000);
            if (response.status === 304) {
                syncStore.patch({ status: "ready", refreshing: false, online: true, checkedAt: nowS, error: null });
                const meta = currentMeta(nowS);
                if (meta) void deps.cache.writeMeta(meta);
                return;
            }
            if (!response.ok) {
                fail({ kind: "error", message: `server answered ${response.status}` });
                return;
            }
            const bytes = await readBody(response, (received, total) => {
                syncStore.patch({ received, total });
            });
            const library = await deps.decodeIndex(bytes);
            const newEtag = response.headers.get("etag") ?? "";
            libraryStore.set(library);
            syncStore.patch({
                status: "ready",
                refreshing: false,
                online: true,
                etag: newEtag,
                fetchedAt: nowS,
                checkedAt: nowS,
                error: null,
            });
            await deps.cache.write(library, { schema: SCHEMA, etag: newEtag, fetchedAt: nowS, checkedAt: nowS });
        } catch (error) {
            // Anything else that rejects is the network: a failed fetch or body read, or the timeout.
            fail(
                error instanceof DecodeError || error instanceof SyntaxError
                    ? { kind: "error", message: `the index can’t be read: ${error.message}` }
                    : { kind: "offline" },
            );
        } finally {
            controller = null;
        }
    }

    function fail(error: ApiFailure): void {
        const stillHasData = libraryStore.get() !== null;
        syncStore.patch({ status: stillHasData ? "ready" : "failed", refreshing: false, online: false, error });
    }

    function currentMeta(
        checkedAt: number,
    ): { schema: number; etag: string; fetchedAt: number; checkedAt: number } | null {
        const state = syncStore.get();
        if (state.etag === null || state.fetchedAt === null) return null;
        return { schema: SCHEMA, etag: state.etag, fetchedAt: state.fetchedAt, checkedAt };
    }

    return {
        syncStore,
        libraryStore,
        boot,
        revalidate,
        refresh: () => revalidate({ force: true, rebuild: true }),
        abort: () => controller?.abort(),
        clear: async () => {
            await deps.cache.clear();
            libraryStore.set(null);
            syncStore.set(INITIAL);
        },
    };
}

/** Stream the body for progress when possible; fall back to arrayBuffer(). */
async function readBody(
    response: Response,
    onProgress: (received: number, total: number | null) => void,
): Promise<Uint8Array> {
    const total = Number(response.headers.get("x-index-length")) || null;
    const body = response.body;
    if (!body || typeof body.getReader !== "function") {
        return new Uint8Array(await response.arrayBuffer());
    }
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onProgress(received, total);
    }
    const merged = new Uint8Array(received);
    let cursor = 0;
    for (const chunk of chunks) {
        merged.set(chunk, cursor);
        cursor += chunk.byteLength;
    }
    return merged;
}
