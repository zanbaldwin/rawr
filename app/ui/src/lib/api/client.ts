// The typed client for the server's own endpoints, other than sync. Every
// outcome is a value: the page says what happened instead of catching.

import type { ExportResponse } from "@rawr/types/ExportResponse";
import type { ScanStatusDto } from "@rawr/types/ScanStatusDto";
import type { StorageStatsDto } from "@rawr/types/StorageStatsDto";
import type { WorkDetail } from "@rawr/types/WorkDetail";
import type { Fetch } from "../fetch";

export type ApiFailure = { kind: "error"; message: string } | { kind: "offline" };

export type ApiResult<T> = { kind: "ok"; value: T } | ApiFailure;

export interface Api {
    /** The versions and files the library holds for one work. */
    work: (id: number) => Promise<ApiResult<WorkDetail>>;
    /** Writes one version to the export target. */
    exportWork: (workId: number) => Promise<ApiResult<ExportResponse>>;
    /** The library scan that runs, or the last one. */
    scan: () => Promise<ApiResult<ScanStatusDto>>;
    /** Starts a scan of the library storage, or joins the one that runs. */
    startScan: () => Promise<ApiResult<ScanStatusDto>>;
    /** The library's sizes in bytes, which the index does not hold. */
    storage: () => Promise<ApiResult<StorageStatsDto>>;
}

/** The download address of a work's best version. */
export function epubUrl(workId: number): string {
    return `/api/v1/works/${workId}/download.epub`;
}

/** The message in an error response's JSON body, if it has one. */
export function serverMessage(body: unknown): string | null {
    if (typeof body !== "object" || body === null || !("message" in body)) return null;
    return typeof body.message === "string" && body.message !== "" ? body.message : null;
}

export function createApi(fetchImpl: Fetch): Api {
    async function call<T>(url: string, init: RequestInit): Promise<ApiResult<T>> {
        let response: Response;
        try {
            response = await fetchImpl(url, { ...init, cache: "no-store" });
        } catch {
            return { kind: "offline" };
        }
        // Every API response is JSON, errors included.
        const body: unknown = await response.json().catch(() => null);
        if (response.ok && body !== null) return { kind: "ok", value: body as T };
        return { kind: "error", message: serverMessage(body) ?? `server answered ${response.status}` };
    }

    return {
        work: (id) => call(`/api/v1/works/${id}`, {}),
        exportWork: (workId) => call(`/api/v1/works/${workId}/export`, { method: "POST" }),
        scan: () => call("/api/v1/scan", {}),
        startScan: () => call("/api/v1/scan", { method: "POST" }),
        storage: () => call("/api/v1/stats", {}),
    };
}
