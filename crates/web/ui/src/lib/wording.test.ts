import { describe, expect, it } from "vitest";
import { isoToDays } from "./days";
import { callMark, describeUploads, formatDuration, formatGap, formatRange, plural, shortFandoms } from "./wording";

// The helpers format numbers and months in the runtime's default locale, so the expectations do too.
const number = (value: number) => new Intl.NumberFormat().format(value);
const longMonth = (iso: string) =>
    new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", timeZone: "UTC" }).format(new Date(iso));

describe("wording", () => {
    it("says a word range the way an applied filter does", () => {
        expect(formatRange("words", { from: 2_000, to: 20_000 })).toBe(
            `${number(2_000)} to under ${number(20_000)} words`,
        );
        expect(formatRange("words", { from: 50_000 })).toBe(`at least ${number(50_000)} words`);
        expect(formatRange("words", { to: 1_000 })).toBe(`under ${number(1_000)} words`);
    });

    it("says whole years and a whole month of days in short", () => {
        expect(formatRange("days", { from: isoToDays("2015-01-01"), to: isoToDays("2018-01-01") })).toBe(
            "2015 to 2017",
        );
        expect(formatRange("days", { from: isoToDays("2020-01-01"), to: isoToDays("2021-01-01") })).toBe("2020");
        expect(formatRange("days", { from: isoToDays("2024-03-01"), to: isoToDays("2024-04-01") })).toBe(
            longMonth("2024-03-01"),
        );
        expect(formatRange("days", { from: isoToDays("2024-12-01"), to: isoToDays("2025-01-01") })).toBe(
            longMonth("2024-12-01"),
        );
    });

    it("gives a drawer the call mark of its fandom", () => {
        expect(callMark("Good Omens - Neil Gaiman & Terry Pratchett")).toBe("GOOD·PRA");
        expect(callMark("The Lord of the Rings - J. R. R. Tolkien")).toBe("LORD·TOL");
        expect(callMark("Original Work")).toBe("ORIG·WOR");
        expect(callMark("She-Ra and the Princesses of Power (2018)")).toBe("SHER·POW");
        expect(callMark("The 100 (TV)")).toBe("100·TV");
        expect(callMark("Arcane: League of Legends (Cartoon 2021)")).toBe("ARCA·LEG");
        expect(callMark("Warrior Nun (TV)")).toBe("WARR·NUN");
        expect(callMark("Arcane")).toBe("ARCA");
        expect(callMark("Girls Like Girls - Hayley Kiyoko (Music Video)")).toBe("GIRL·KIY");
    });

    it("shortens fandoms and keeps each short name once", () => {
        expect(
            shortFandoms([
                "Percy Jackson and the Olympians - Rick Riordan",
                "Percy Jackson and the Olympians - All Media Types",
                "Good Omens - Neil Gaiman & Terry Pratchett",
            ]),
        ).toEqual(["Percy Jackson and the Olympians", "Good Omens"]);
    });

    it("says how often chapters come", () => {
        expect(formatGap(1)).toBe("every day or so");
        expect(formatGap(3.2)).toBe("every ~3 days");
        expect(formatGap(10)).toBe("every ~1 week");
        expect(formatGap(95, false)).toBe("every 3 months");
    });

    it("counts in the singular for one", () => {
        expect(plural(1, "work")).toBe("1 work");
        expect(plural(2, "work")).toBe("2 works");
        expect(plural(2, "series", "series")).toBe("2 series");
    });

    it("says how long a scan took", () => {
        expect(formatDuration(12.4)).toBe("12 s");
        expect(formatDuration(263)).toBe("4 min 23 s");
        expect(formatDuration(3_900)).toBe("1 h 5 min");
    });

    it("sums up a run of uploads, a failed request as failed", () => {
        const work = {
            work_id: 900_000_001,
            title: "A Work",
            hash: "00000001",
            path: "a.epub",
            size: 1,
            compression: "none",
        };
        expect(
            describeUploads([
                { name: "a.html", state: { kind: "done", outcome: { status: "added", work } } },
                { name: "b.html", state: { kind: "done", outcome: { status: "added", work } } },
                { name: "c.html", state: { kind: "failed", failure: { kind: "offline" } } },
            ]),
        ).toBe("3 files: 2 added, 1 failed.");
    });
});
