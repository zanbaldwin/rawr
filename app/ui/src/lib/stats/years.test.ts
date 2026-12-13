import { describe, expect, it } from "vitest";
import { isoToDays } from "../days";
import { AO3_OPENED, PRE_AO3, yearBinLabel, yearBinOf, yearBinRange } from "./years";

describe("the year bins", () => {
    it("put every day before AO3 opened in the pre-AO3 bin", () => {
        expect(yearBinOf(isoToDays("1950-06-01"))).toBe(PRE_AO3);
        expect(yearBinOf(isoToDays("2008-10-02"))).toBe(PRE_AO3);
        expect(yearBinOf(isoToDays("2008-10-03"))).toBe(2008);
        expect(yearBinOf(isoToDays("2009-01-01"))).toBe(2009);
        expect(yearBinLabel(PRE_AO3)).toBe("pre-AO3");
        expect(yearBinLabel(2008)).toBe("2008");
    });

    it("give the days of a span of bins", () => {
        expect(yearBinRange(PRE_AO3, PRE_AO3)).toEqual({ to: AO3_OPENED });
        expect(yearBinRange(PRE_AO3, 2012)).toEqual({ to: isoToDays("2013-01-01") });
        expect(yearBinRange(2008, 2008)).toEqual({ from: AO3_OPENED, to: isoToDays("2009-01-01") });
        expect(yearBinRange(2014, 2015)).toEqual({ from: isoToDays("2014-01-01"), to: isoToDays("2016-01-01") });
    });
});
