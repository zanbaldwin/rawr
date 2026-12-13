// One decode job: the index or a summaries response, from bytes. It runs in
// the worker of `decoder.ts`, or on the main thread when there is none.

import { DecodeError, decodeBytes } from "../library/decode";
import type { Library } from "../library/library";
import type { StoredBucket } from "../sync/summaries";
import { bucketsFromBytes } from "../sync/summaries";

export type DecodeRequest = { id: number; kind: "index" | "summaries"; bytes: Uint8Array };

export type DecodeResponse =
    | { id: number; ok: true; value: Library | StoredBucket[] | null }
    | { id: number; ok: false; name: string; message: string };

/** One request's work, wherever it runs. An error travels as its name and message. */
export function runDecode({ id, kind, bytes }: DecodeRequest): DecodeResponse {
    try {
        return { id, ok: true, value: kind === "index" ? decodeBytes(bytes) : bucketsFromBytes(bytes) };
    } catch (error) {
        const { name, message } = error instanceof Error ? error : new Error(String(error));
        return { id, ok: false, name: error instanceof DecodeError ? "DecodeError" : name, message };
    }
}

/** The error that `runDecode` sent, as the class that sync tells apart. */
export function errorOf(name: string, message: string): Error {
    if (name === "DecodeError") return new DecodeError(message);
    if (name === "SyntaxError") return new SyntaxError(message);
    return new Error(message);
}
