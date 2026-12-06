import type { ScanStatusDto } from "@rawr/types/ScanStatusDto";
import { describe, expect, it, vi } from "vitest";
import type { ApiResult } from "./api/client";
import { createScan } from "./scan";

function status(running: boolean, changed = 0): ScanStatusDto {
    return {
        running,
        discovered: 10,
        processed: running ? 4 : 10,
        changed,
        errors: 0,
        started_at: 1_800_000_000,
        finished_at: running ? null : 1_800_000_060,
    };
}

const ok = (value: ScanStatusDto): ApiResult<ScanStatusDto> => ({ kind: "ok", value });

/** A scan whose polls answer in turn with `answers`. */
function scanWith(start: ApiResult<ScanStatusDto>, answers: ApiResult<ScanStatusDto>[]) {
    const onChanged = vi.fn();
    const sleep = vi.fn((_ms: number) => Promise.resolve());
    const scan = createScan({
        api: {
            startScan: () => Promise.resolve(start),
            scan: () => Promise.resolve(answers.shift() ?? ok(status(false))),
        },
        sleep,
        onChanged,
    });
    return { scan, onChanged, sleep };
}

describe("library scan", () => {
    it("follows a scan to its end, then asks for a sync when it changed files", async () => {
        const { scan, onChanged } = scanWith(ok(status(true)), [ok(status(true, 1)), ok(status(false, 3))]);
        await scan.start();
        expect(scan.scanStore.get()).toEqual({ status: status(false, 3), failure: null });
        expect(onChanged).toHaveBeenCalledOnce();
    });

    it("asks for no sync when the scan changed nothing", async () => {
        const { scan, onChanged } = scanWith(ok(status(true)), [ok(status(false))]);
        await scan.start();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it("shows a scan that already ended without following it", async () => {
        const { scan, onChanged, sleep } = scanWith(ok(status(true)), [ok(status(false, 5))]);
        await scan.load();
        expect(scan.scanStore.get().status).toEqual(status(false, 5));
        expect(sleep).not.toHaveBeenCalled();
        expect(onChanged).not.toHaveBeenCalled();
    });

    it("keeps following through failed polls, waiting longer after each, and says why meanwhile", async () => {
        const { scan, onChanged, sleep } = scanWith(ok(status(true)), [
            { kind: "offline" },
            { kind: "offline" },
            ok(status(false, 2)),
        ]);
        const states: unknown[] = [];
        scan.scanStore.subscribe(() => states.push(scan.scanStore.get()));
        await scan.start();
        expect(sleep.mock.calls).toEqual([[1_000], [2_000], [4_000]]);
        expect(states).toContainEqual({ status: status(true), failure: { kind: "offline" } });
        expect(scan.scanStore.get()).toEqual({ status: status(false, 2), failure: null });
        expect(onChanged).toHaveBeenCalledOnce();
    });

    it("asks for a sync when any answer shows that a running scan ended with changes", async () => {
        const onChanged = vi.fn();
        const answers = [ok(status(true)), ok(status(false, 4))];
        const scan = createScan({
            api: { scan: () => Promise.resolve(answers.shift()!), startScan: () => Promise.resolve(answers.shift()!) },
            // The follow never polls: only the second command's answer shows the end.
            sleep: () => new Promise(() => undefined),
            onChanged,
        });
        void scan.load();
        await vi.waitFor(() => expect(scan.scanStore.get().status).toEqual(status(true)));
        await scan.start();
        expect(onChanged).toHaveBeenCalledOnce();
    });

    it("says why a scan could not start", async () => {
        const { scan } = scanWith({ kind: "error", message: "busy" }, []);
        await scan.start();
        expect(scan.scanStore.get()).toEqual({ status: null, failure: { kind: "error", message: "busy" } });
    });
});
