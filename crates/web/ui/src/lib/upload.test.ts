import type { UploadOutcome } from "@rawr/types/UploadOutcome";
import type { UploadResponse } from "@rawr/types/UploadResponse";
import { describe, expect, it, vi } from "vitest";
import type { ApiResult } from "./api/client";
import type { UploadFile } from "./upload";
import { createUploads, uploading } from "./upload";

const work = {
    work_id: 900_000_001,
    title: "A Work",
    hash: "00000001",
    path: "a.epub",
    size: 100,
    compression: "none",
};

function answer(outcome: UploadOutcome): ApiResult<UploadResponse> {
    return {
        kind: "ok",
        value: {
            dry_run: false,
            snapshot: "s",
            results: [{ filename: "f", outcome }],
            summary: { added: 0, upgraded: 0, unchanged: 0, outdated: 0, failed: 0 },
        },
    };
}

/** Each upload waits until the test settles it by file name. */
function heldUploads() {
    const pending = new Map<string, (result: ApiResult<UploadResponse>) => void>();
    const uploadFile: UploadFile = (file) => new Promise((resolve) => pending.set(file.name, resolve));
    return { uploadFile, pending };
}

const files = (...names: string[]) => names.map((name) => new File(["<html></html>"], name));

describe("uploads", () => {
    it("uploads two files at a time, in order", async () => {
        const { uploadFile, pending } = heldUploads();
        const uploads = createUploads({ uploadFile, onChanged: () => undefined });
        const done = uploads.start(files("a.html", "b.html", "c.html"));
        expect([...pending.keys()]).toEqual(["a.html", "b.html"]);
        expect(uploads.uploadsStore.get().map((upload) => upload.state.kind)).toEqual([
            "uploading",
            "uploading",
            "queued",
        ]);
        pending.get("a.html")!(answer({ status: "unchanged", work }));
        await vi.waitFor(() => expect(pending.has("c.html")).toBe(true));
        pending.get("b.html")!(answer({ status: "unchanged", work }));
        pending.get("c.html")!(answer({ status: "unchanged", work }));
        await done;
        expect(uploading(uploads.uploadsStore.get())).toBe(false);
    });

    it("asks for one sync after the last upload when a file changed the library", async () => {
        const onChanged = vi.fn();
        const results = [answer({ status: "added", work }), answer({ status: "unchanged", work })];
        const uploads = createUploads({ uploadFile: () => Promise.resolve(results.shift()!), onChanged });
        await uploads.start(files("a.html", "b.html"));
        expect(onChanged).toHaveBeenCalledOnce();
    });

    it("asks for no sync when no file changed the library", async () => {
        const onChanged = vi.fn();
        const uploads = createUploads({
            uploadFile: () => Promise.resolve(answer({ status: "unchanged", work })),
            onChanged,
        });
        await uploads.start(files("a.html"));
        expect(onChanged).not.toHaveBeenCalled();
    });

    it("keeps each file's own outcome, a failed request included", async () => {
        const results: ApiResult<UploadResponse>[] = [
            answer({ status: "failed", message: "not a work", kind: "parse" }),
            { kind: "offline" },
        ];
        const uploads = createUploads({ uploadFile: () => Promise.resolve(results.shift()!), onChanged: vi.fn() });
        await uploads.start(files("a.html", "b.html"));
        expect(uploads.uploadsStore.get()).toEqual([
            {
                name: "a.html",
                state: { kind: "done", outcome: { status: "failed", message: "not a work", kind: "parse" } },
            },
            { name: "b.html", state: { kind: "failed", failure: { kind: "offline" } } },
        ]);
    });
});
