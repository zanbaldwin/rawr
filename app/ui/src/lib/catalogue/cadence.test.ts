import { describe, expect, it } from "vitest";
import type { CadenceWork } from "./cadence";
import { estimateCadence } from "./cadence";

/** Three chapters over 100 days: one every 50 days, the next due on day 1150. */
const WORK: CadenceWork = { complete: false, published: 1_000, updated: 1_100, chapters: 3, history: [] };

describe("estimateCadence", () => {
    it("averages the gap from the published date when there is no history", () => {
        expect(estimateCadence(WORK, 1_180)).toEqual({ gap: 50, due: 1_150, overdue: 1, likely: true });
    });

    it("gives no estimate for a complete, one-chapter or stale work", () => {
        expect(estimateCadence({ ...WORK, complete: true }, 1_180)).toBeNull();
        expect(estimateCadence({ ...WORK, chapters: 1 }, 1_180)).toBeNull();
        expect(estimateCadence(WORK, 1_100 + 731)).toBeNull();
        expect(estimateCadence(WORK, 1_100 + 730)).not.toBeNull();
    });

    it("gives no estimate when the dates give no forward gap", () => {
        expect(estimateCadence({ ...WORK, published: 1_100 }, 1_180)).toBeNull();
    });

    it("is likely past one gap and up to three", () => {
        expect(estimateCadence(WORK, 1_150)?.likely).toBe(false);
        expect(estimateCadence(WORK, 1_151)?.likely).toBe(true);
        expect(estimateCadence(WORK, 1_250)?.likely).toBe(true);
        expect(estimateCadence(WORK, 1_251)).toMatchObject({ likely: false, overdue: 3 });
    });

    it("averages over the most recent stretch: the earliest of the three points before the last", () => {
        const work: CadenceWork = {
            complete: false,
            published: 0,
            updated: 500,
            chapters: 6,
            history: [
                { day: 100, chapters: 2 },
                { day: 110, chapters: 3 },
                { day: 400, chapters: 4 },
                { day: 450, chapters: 5 },
            ],
        };
        // From (110, 3) to (500, 6); the published formula would say 100.
        expect(estimateCadence(work, 600)?.gap).toBe(130);
    });

    it("ignores versions on or after the update, and versions with as many chapters", () => {
        const history = [
            { day: 1_100, chapters: 2 },
            { day: 1_050, chapters: 3 },
        ];
        expect(estimateCadence({ ...WORK, history }, 1_180)?.gap).toBe(50);
    });
});
