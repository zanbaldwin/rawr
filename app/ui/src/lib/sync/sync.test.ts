import { describe, expect, it } from "vitest";
import { decode, decodeBytes, SCHEMA } from "../library/decode";
import { syntheticIndex } from "../library/fixture";
import { createMemoryCache } from "./cache";
import type { SyncDeps } from "./sync";
import { createSync, serverState } from "./sync";

interface FakeResponseInit {
    status: number;
    etag?: string;
    body?: string;
}

function fakeResponse({ status, etag, body }: FakeResponseInit): Response {
    const headers = new Headers();
    if (etag) headers.set("etag", etag);
    if (body) headers.set("x-index-length", String(body.length));
    return {
        status,
        ok: status >= 200 && status < 300,
        headers,
        body: null,
        arrayBuffer: () => Promise.resolve(new TextEncoder().encode(body ?? "").buffer),
    } as unknown as Response;
}

/** Decodes on the test's own thread, as the app does when its worker cannot start. */
const decodeIndex = (bytes: Uint8Array) => Promise.resolve(decodeBytes(bytes));

function indexBody(): string {
    return JSON.stringify(syntheticIndex());
}

interface Harness {
    deps: SyncDeps;
    calls: { url: string; headers: Record<string, string>; cache: string }[];
    respond: (init: FakeResponseInit | Error) => void;
    clock: { now: number };
}

function harness(queue: (FakeResponseInit | Error)[] = []): Harness {
    const calls: Harness["calls"] = [];
    const pending = [...queue];
    const clock = { now: 1_800_000_000_000 };
    const deps: SyncDeps = {
        fetchImpl: (url, init) => {
            calls.push({
                url: String(url),
                headers: (init?.headers as Record<string, string>) ?? {},
                cache: String(init?.cache),
            });
            const next = pending.shift();
            if (!next) return Promise.reject(new Error("no response queued"));
            if (next instanceof Error) return Promise.reject(next);
            return Promise.resolve(fakeResponse(next));
        },
        cache: createMemoryCache(),
        now: () => clock.now,
        timeout: () => new AbortController().signal,
        decodeIndex,
    };
    return { deps, calls, respond: (r) => pending.push(r), clock };
}

describe("sync engine", () => {
    it("first run: 200 populates the library and the cache", async () => {
        const h = harness([{ status: 200, etag: '"abc-br"', body: indexBody() }]);
        const sync = createSync(h.deps);
        await sync.boot();
        await sync.revalidate();
        expect(sync.syncStore.get().status).toBe("ready");
        expect(sync.syncStore.get().online).toBe(true);
        expect(sync.syncStore.get().etag).toBe('"abc-br"');
        expect(sync.libraryStore.get()?.count).toBe(4);
        const cached = await h.deps.cache.read();
        expect(cached?.meta.etag).toBe('"abc-br"');
    });

    it("304 moves checkedAt but not fetchedAt, and sends If-None-Match", async () => {
        const h = harness([{ status: 200, etag: '"abc-br"', body: indexBody() }, { status: 304 }]);
        const sync = createSync(h.deps);
        await sync.boot();
        await sync.revalidate(); // join boot's un-awaited initial sync
        const fetchedAt = sync.syncStore.get().fetchedAt;
        h.clock.now += 120_000;
        await sync.refresh();
        expect(h.calls[1]?.headers["If-None-Match"]).toBe('"abc-br"');
        expect(sync.syncStore.get().fetchedAt).toBe(fetchedAt);
        expect(sync.syncStore.get().checkedAt).toBe(Math.round(h.clock.now / 1000));
    });

    it("a failed refresh keeps the data: ready, offline, error set", async () => {
        const h = harness([{ status: 200, etag: '"abc-br"', body: indexBody() }, new Error("network down")]);
        const sync = createSync(h.deps);
        await sync.boot();
        await sync.revalidate(); // join boot's un-awaited initial sync
        h.clock.now += 120_000;
        await sync.refresh();
        const state = sync.syncStore.get();
        expect(state.status).toBe("ready");
        expect(state.online).toBe(false);
        expect(state.error).toEqual({ kind: "offline" });
        expect(sync.libraryStore.get()?.count).toBe(4);
    });

    it("a failed first run goes to failed", async () => {
        const h = harness([new Error("no route to host")]);
        const sync = createSync(h.deps);
        await sync.boot();
        expect(sync.syncStore.get().status).toBe("failed");
        expect(sync.libraryStore.get()).toBeNull();
    });

    it("boot renders from a cached copy before any network", async () => {
        const h = harness([new Error("nas asleep")]);
        const library = decode(syntheticIndex());
        await h.deps.cache.write(library, { schema: SCHEMA, etag: '"abc-br"', fetchedAt: 1, checkedAt: 1 });
        const sync = createSync(h.deps);
        await sync.boot();
        // Library present even though revalidation failed.
        expect(sync.libraryStore.get()?.count).toBe(4);
        expect(sync.syncStore.get().status).toBe("ready");
        expect(sync.syncStore.get().online).toBe(false);
    });

    it("a schema bump discards the cached copy", async () => {
        const h = harness([{ status: 200, etag: '"new-br"', body: indexBody() }]);
        const library = decode(syntheticIndex());
        const stale = { ...library, schema: SCHEMA - 1 };
        await h.deps.cache.write(stale, { schema: SCHEMA - 1, etag: '"old-br"', fetchedAt: 1, checkedAt: 1 });
        const sync = createSync(h.deps);
        await sync.boot();
        await sync.revalidate();
        // No If-None-Match: the stale cache must not be revalidated.
        expect(h.calls[0]?.headers["If-None-Match"]).toBeUndefined();
        expect(sync.syncStore.get().etag).toBe('"new-br"');
    });

    it("two concurrent revalidates issue one fetch", async () => {
        const h = harness([{ status: 200, etag: '"abc-br"', body: indexBody() }]);
        const sync = createSync(h.deps);
        await Promise.all([sync.revalidate({ force: true }), sync.revalidate({ force: true })]);
        expect(h.calls.length).toBe(1);
    });

    it("respects the staleness window unless forced", async () => {
        const h = harness([{ status: 200, etag: '"abc-br"', body: indexBody() }, { status: 304 }, { status: 304 }]);
        const sync = createSync(h.deps);
        await sync.boot();
        await sync.revalidate(); // within 60 s of boot's check — no fetch
        expect(h.calls.length).toBe(1);
        await sync.refresh(); // forced — fetches
        expect(h.calls.length).toBe(2);
        h.clock.now += 120_000;
        await sync.revalidate(); // stale now — fetches
        expect(h.calls.length).toBe(3);
    });

    it("asks the server to rebuild only on the manual refresh, never on boot or a routine check", async () => {
        const h = harness([{ status: 200, etag: '"abc-br"', body: indexBody() }, { status: 304 }, { status: 304 }]);
        const sync = createSync(h.deps);
        await sync.boot();
        await sync.revalidate(); // join boot's un-awaited initial sync
        expect(h.calls[0]?.url).toBe("/api/v1/index");
        await sync.refresh();
        expect(h.calls[1]?.url).toBe("/api/v1/index?refresh=1");
        h.clock.now += 120_000;
        await sync.revalidate();
        expect(h.calls[2]?.url).toBe("/api/v1/index");
        expect(h.calls.map((call) => call.cache)).toEqual(["no-store", "no-store", "no-store"]);
    });
});

describe("the revalidation timeout", () => {
    /** A server that answers when told to, and a body that arrives when told to. Both fail once the request is
     * aborted, as fetch does. */
    function slowServer() {
        const timer = new AbortController();
        const gates = { headers: () => {}, body: () => {} };
        const fetchImpl: SyncDeps["fetchImpl"] = (_, init) => {
            const signal = init?.signal as AbortSignal;
            const aborted = new Promise<never>((_, reject) =>
                signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
            );
            const body = new Promise<ArrayBuffer>((resolve) => {
                gates.body = () => resolve(new TextEncoder().encode(indexBody()).buffer);
            });
            const response = {
                status: 200,
                ok: true,
                headers: new Headers({ etag: '"new-br"' }),
                body: null,
                arrayBuffer: () => Promise.race([body, aborted]),
            } as unknown as Response;
            return Promise.race([
                new Promise<Response>((resolve) => {
                    gates.headers = () => resolve(response);
                }),
                aborted,
            ]);
        };
        return { timer, gates, fetchImpl };
    }

    async function withCachedLibrary(fetchImpl: SyncDeps["fetchImpl"], timer: AbortController) {
        const cache = createMemoryCache();
        await cache.write(decode(syntheticIndex()), { schema: SCHEMA, etag: '"old-br"', fetchedAt: 1, checkedAt: 1 });
        const sync = createSync({
            fetchImpl,
            cache,
            now: () => 1_800_000_000_000,
            timeout: () => timer.signal,
            decodeIndex,
        });
        await sync.boot();
        return sync;
    }

    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

    it("does not cut off a body that the server has started to send", async () => {
        const { timer, gates, fetchImpl } = slowServer();
        const sync = await withCachedLibrary(fetchImpl, timer);
        gates.headers();
        await tick();
        timer.abort();
        gates.body();
        await sync.revalidate();
        expect(sync.syncStore.get()).toMatchObject({ online: true, etag: '"new-br"', error: null });
    });

    it("gives up when the server has not answered in time", async () => {
        const { timer, fetchImpl } = slowServer();
        const sync = await withCachedLibrary(fetchImpl, timer);
        timer.abort();
        await sync.revalidate();
        expect(sync.syncStore.get()).toMatchObject({ status: "ready", online: false, error: { kind: "offline" } });
    });
});

describe("serverState", () => {
    it("is checking until the first request of a visit answers, then reachable or offline", async () => {
        const { deps, respond } = harness([new TypeError("Failed to fetch")]);
        const sync = createSync(deps);
        expect(serverState(sync.syncStore.get())).toBe("checking");
        await sync.boot();
        await sync.revalidate();
        expect(serverState(sync.syncStore.get())).toBe("offline");
        respond({ status: 200, etag: '"e1"', body: indexBody() });
        await sync.refresh();
        expect(serverState(sync.syncStore.get())).toBe("reachable");
    });
});
