import { describe, expect, it } from "vitest";
import { markRows } from "./catalogue";
import { catalogueWith, TODAY } from "./fixture";
import { PRESETS, presetCount, presetOn, togglePreset } from "./presets";
import { DEFAULT_STATE, setChoice, setRange } from "./query";

const STALE = PRESETS.find((preset) => preset.key === "stale")!;
const LONG = PRESETS.find((preset) => preset.key === "unread-long")!;

describe("presets", () => {
    it("choose only values that the facets have", () => {
        const { facets } = catalogueWith([{}]);
        for (const preset of PRESETS) {
            for (const { facet, value } of preset.choices) expect(facets[facet].index.has(value)).toBe(true);
        }
    });

    it("replace every other filter and set their sort when turned on", () => {
        const before = setRange(setChoice(DEFAULT_STATE, "fandom", "Fandom One", "include"), "length", { from: 5 });
        const state = togglePreset({ ...before, text: "coffee" }, LONG);
        expect(state.text).toBe("coffee");
        expect(state.ranges).toEqual({});
        expect(state.choices.fandom).toBeUndefined();
        expect(state.sort).toBe("words");
        expect(presetOn(state, LONG)).toBe(true);
        expect(presetOn(state, STALE)).toBe(false);
    });

    it("stay on while other values are chosen too", () => {
        const state = setChoice(togglePreset(DEFAULT_STATE, STALE), "fandom", "Fandom Two", "include");
        expect(presetOn(state, STALE)).toBe(true);
        expect(presetOn(setChoice(state, "status", "stale", "exclude"), STALE)).toBe(false);
    });

    it("drop only their own values and the sort when turned off", () => {
        const state = setChoice(togglePreset(DEFAULT_STATE, LONG), "fandom", "Fandom Two", "include");
        const off = togglePreset(state, LONG);
        expect(off.choices).toEqual({ fandom: new Map([["Fandom Two", "include"]]) });
        expect(off.sort).toBe(DEFAULT_STATE.sort);
    });

    it("count the works each one shows on its own, without the hidden ones", () => {
        const catalogue = catalogueWith([
            { complete: false, updated: TODAY - 800 },
            { complete: false, updated: TODAY - 900 },
            { complete: false, updated: TODAY - 1 },
        ]);
        expect(presetCount(catalogue, STALE, new Uint8Array(3))).toBe(2);
        expect(presetCount(catalogue, STALE, markRows(catalogue, [catalogue.library.id[1]!]))).toBe(1);
    });
});
