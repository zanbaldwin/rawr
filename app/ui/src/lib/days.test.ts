import { describe, expect, it } from "vitest";
import { dayOfSeconds, dayToIso, isoToDays, localToday, parseDay, startOfMonth, startOfYear, yearOf } from "./days";

describe("days", () => {
    it("converts ISO dates to wire days and back", () => {
        expect(isoToDays("1970-01-02")).toBe(1);
        expect(isoToDays("2026-10-23")).toBe(20749);
        expect(dayToIso(20749)).toBe("2026-10-23");
    });

    it("takes today from the local calendar, even late in the evening", () => {
        expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe(isoToDays("2026-01-05"));
    });

    it("parses only real dates from untrusted text", () => {
        expect(parseDay("2024-02-29")).toBe(isoToDays("2024-02-29"));
        for (const junk of ["", "junk", "2023-02-29", "2026-1-5", "2026-01-05x", "2026-13-01"]) {
            expect(parseDay(junk)).toBeNull();
        }
    });

    it("gives the UTC day of a Unix-seconds timestamp", () => {
        expect(dayOfSeconds(86_399)).toBe(0);
        expect(dayOfSeconds(86_400)).toBe(1);
    });

    it("finds the start of a month and of a year, across the year's end", () => {
        expect(startOfMonth(isoToDays("2025-12-31"))).toBe(isoToDays("2025-12-01"));
        expect(startOfMonth(isoToDays("2025-12-31"), 1)).toBe(isoToDays("2026-01-01"));
        expect(yearOf(isoToDays("2025-12-31"))).toBe(2025);
        expect(startOfYear(2026)).toBe(isoToDays("2026-01-01"));
    });
});
