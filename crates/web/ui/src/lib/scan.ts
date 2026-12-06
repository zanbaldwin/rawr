// The library scan: the server walks its storage for works that another
// machine wrote there. The scan runs on the server; this follows it while
// it runs, through failed polls, and asks for a sync when it changed files.

import type { ScanStatusDto } from "@rawr/types/ScanStatusDto";
import type { Api, ApiFailure, ApiResult } from "./api/client";
import type { Readable } from "./store";
import { createStore } from "./store";

export interface ScanState {
    /** The server's last answer; `null` until it first answers. */
    status: ScanStatusDto | null;
    /** Why the last request failed; `null` once the server answers. */
    failure: ApiFailure | null;
}

export interface ScanDeps {
    api: Pick<Api, "scan" | "startScan">;
    /** Waits between two polls. */
    sleep: (ms: number) => Promise<void>;
    /** A scan that was running ended with changed files: the index needs a sync. */
    onChanged: () => void;
}

export interface Scan {
    scanStore: Readable<ScanState>;
    /** Asks for the status, and follows a scan that runs. */
    load: () => Promise<void>;
    /** Starts a scan, or joins the one that runs, and follows it to its end. */
    start: () => Promise<void>;
}

const POLL_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;

export function createScan(deps: ScanDeps): Scan {
    const scanStore = createStore<ScanState>({ status: null, failure: null });
    let following: Promise<void> | null = null;

    async function ask(request: () => Promise<ApiResult<ScanStatusDto>>): Promise<boolean> {
        const result = await request();
        if (result.kind !== "ok") {
            scanStore.patch({ failure: result });
            return false;
        }
        const before = scanStore.get().status;
        scanStore.set({ status: result.value, failure: null });
        // Whichever answer first shows the end of a scan that was running.
        if (before?.running && !result.value.running && result.value.changed > 0) deps.onChanged();
        return true;
    }

    /** Polls while the last status says the scan runs, waiting longer after each failed poll. */
    async function follow(): Promise<void> {
        let wait = POLL_MS;
        while (scanStore.get().status?.running) {
            await deps.sleep(wait);
            wait = (await ask(deps.api.scan)) ? POLL_MS : Math.min(wait * 2, LONGEST_WAIT_MS);
        }
    }

    /** One follow at a time, however many commands ask for it. */
    function followRunning(): Promise<void> {
        if (!scanStore.get().status?.running) return Promise.resolve();
        following ??= follow().finally(() => {
            following = null;
        });
        return following;
    }

    return {
        scanStore,
        async load() {
            if (following) return following;
            if (await ask(deps.api.scan)) await followRunning();
        },
        async start() {
            if (await ask(deps.api.startScan)) await followRunning();
        },
    };
}
