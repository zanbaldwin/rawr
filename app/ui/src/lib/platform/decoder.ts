// The decode adapter: the index and the summary buckets arrive as bytes,
// a worker parses and decodes them, and the results come back by
// structured clone, as they do from IndexedDB. If the worker cannot start,
// for example offline before the browser has its script, the same work
// runs on the main thread.

import type { Library } from "../library/library";
import type { StoredBucket } from "../sync/summaries";
import type { DecodeRequest, DecodeResponse } from "./decode-job";
import { errorOf, runDecode } from "./decode-job";

export interface Decoder {
    decodeIndex: (bytes: Uint8Array) => Promise<Library>;
    readBuckets: (bytes: Uint8Array) => Promise<StoredBucket[] | null>;
}

export function createDecoder(): Decoder {
    const pending = new Map<number, { request: DecodeRequest; settle: (response: DecodeResponse) => void }>();
    let next = 0;
    let worker: Worker | null = null;
    try {
        worker = new Worker(new URL("./decode-worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = ({ data }: MessageEvent<DecodeResponse>) => {
            pending.get(data.id)?.settle(data);
            pending.delete(data.id);
        };
        worker.onerror = () => {
            // The script did not load: the requests it holds, and all later ones, run here. The bytes were copied,
            // not transferred, so they are still whole.
            worker = null;
            for (const { request, settle } of pending.values()) settle(runDecode(request));
            pending.clear();
        };
    } catch {
        worker = null;
    }

    function run(kind: DecodeRequest["kind"], bytes: Uint8Array): Promise<DecodeResponse> {
        const request = { id: next++, kind, bytes };
        if (!worker) return Promise.resolve(runDecode(request));
        const running = worker;
        return new Promise((settle) => {
            pending.set(request.id, { request, settle });
            running.postMessage(request);
        });
    }

    const resultOf = <T>(response: DecodeResponse): T => {
        if (!response.ok) throw errorOf(response.name, response.message);
        return response.value as T;
    };
    return {
        decodeIndex: (bytes) => run("index", bytes).then(resultOf<Library>),
        readBuckets: (bytes) => run("summaries", bytes).then(resultOf<StoredBucket[] | null>),
    };
}
