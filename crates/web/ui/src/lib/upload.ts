// Uploads: one request per file, two at a time. When a file added to or
// changed the library, the index needs a sync once the last upload ends.

import type { UploadOutcome } from "@rawr/types/UploadOutcome";
import type { UploadResponse } from "@rawr/types/UploadResponse";
import type { ApiFailure, ApiResult } from "./api/client";
import type { Readable } from "./store";
import { createStore } from "./store";

/** Sends one file to the library; `onProgress` gets the part sent, from 0 to 1. */
export type UploadFile = (file: File, onProgress: (fraction: number) => void) => Promise<ApiResult<UploadResponse>>;

export type UploadState =
    | { kind: "queued" }
    | { kind: "uploading"; fraction: number }
    | { kind: "done"; outcome: UploadOutcome }
    | { kind: "failed"; failure: ApiFailure };

export interface Upload {
    name: string;
    state: UploadState;
}

export interface UploadDeps {
    uploadFile: UploadFile;
    /** An upload changed the library: the index needs a sync. */
    onChanged: () => void;
}

export interface Uploads {
    /** The files of the last start, in the order given. */
    uploadsStore: Readable<readonly Upload[]>;
    /** Uploads the files, unless an upload still runs. */
    start: (files: readonly File[]) => Promise<void>;
}

const AT_A_TIME = 2;

const CHANGES_LIBRARY: ReadonlySet<UploadOutcome["status"]> = new Set(["added", "upgraded", "outdated"]);

/** Whether a file of the list still waits or uploads. */
export function uploading(uploads: readonly Upload[]): boolean {
    return uploads.some(({ state }) => state.kind === "queued" || state.kind === "uploading");
}

function finalState(result: ApiResult<UploadResponse>): UploadState {
    if (result.kind !== "ok") return { kind: "failed", failure: result };
    const outcome = result.value.results[0]?.outcome;
    return outcome ? { kind: "done", outcome } : { kind: "failed", failure: { kind: "error", message: "no result" } };
}

export function createUploads(deps: UploadDeps): Uploads {
    const uploadsStore = createStore<readonly Upload[]>([]);
    const setState = (index: number, state: UploadState) =>
        uploadsStore.set(uploadsStore.get().map((upload, at) => (at === index ? { ...upload, state } : upload)));

    return {
        uploadsStore,
        async start(files) {
            if (files.length === 0 || uploading(uploadsStore.get())) return;
            uploadsStore.set(files.map((file) => ({ name: file.name, state: { kind: "queued" } })));
            let next = 0;
            let changed = false;
            const worker = async () => {
                for (let index = next++; index < files.length; index = next++) {
                    setState(index, { kind: "uploading", fraction: 0 });
                    const state = finalState(
                        await deps.uploadFile(files[index]!, (fraction) =>
                            setState(index, { kind: "uploading", fraction }),
                        ),
                    );
                    if (state.kind === "done" && CHANGES_LIBRARY.has(state.outcome.status)) changed = true;
                    setState(index, state);
                }
            };
            await Promise.all(Array.from({ length: Math.min(AT_A_TIME, files.length) }, worker));
            if (changed) deps.onChanged();
        },
    };
}
