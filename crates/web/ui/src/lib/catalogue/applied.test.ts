import { describe, expect, it } from "vitest";
import { appliedFilters, removeApplied } from "./applied";
import { PRESETS, togglePreset } from "./presets";
import { DEFAULT_STATE, isLanding, setChoice, setRange } from "./query";

const LONG = PRESETS.find((preset) => preset.key === "unread-long")!;

describe("appliedFilters", () => {
    it("lists the words, then each facet's values and range", () => {
        let state = setChoice({ ...DEFAULT_STATE, text: " tea " }, "freeform", "Angst", "exclude");
        state = setRange(setChoice(state, "fandom", "Fandom One", "include"), "length", { from: 5 });
        expect(appliedFilters(state).map((applied) => applied.kind)).toEqual(["words", "value", "range", "value"]);
        expect(appliedFilters(state)[0]).toEqual({ kind: "words", text: "tea" });
    });

    it("keeps a quick view's own values under its filter", () => {
        const state = setChoice(togglePreset(DEFAULT_STATE, LONG), "length", "1k-10k", "include");
        expect(appliedFilters(state)).toEqual([
            { kind: "preset", preset: LONG },
            { kind: "value", facet: "length", value: "1k-10k", choice: "include" },
        ]);
    });

    it("folds six values with the same choice into one filter", () => {
        const names = ["a", "b", "c", "d", "e", "f"];
        const state = names.reduce((next, name) => setChoice(next, "freeform", name, "include"), DEFAULT_STATE);
        expect(appliedFilters(state)).toEqual([
            { kind: "values", facet: "freeform", choice: "include", values: names },
        ]);
        expect(appliedFilters(setChoice(state, "freeform", "f", "exclude"))).toHaveLength(6);
    });

    it("shows 'all works' only when nothing else is applied", () => {
        expect(appliedFilters({ ...DEFAULT_STATE, browseAll: true })).toEqual([{ kind: "all" }]);
        expect(appliedFilters({ ...DEFAULT_STATE, browseAll: true, text: "tea" })).toHaveLength(1);
    });
});

describe("removeApplied", () => {
    it("takes away exactly what one filter stands for", () => {
        const names = ["a", "b", "c", "d", "e", "f"];
        const start = setRange(togglePreset({ ...DEFAULT_STATE, text: "tea" }, LONG), "added", { to: 9 });
        let state = names.reduce((next, name) => setChoice(next, "freeform", name, "include"), start);
        expect(appliedFilters(state).map((applied) => applied.kind)).toEqual(["words", "preset", "range", "values"]);
        for (const applied of appliedFilters(state)) state = removeApplied(state, applied);
        expect(isLanding(state)).toBe(true);
        expect(removeApplied({ ...DEFAULT_STATE, browseAll: true }, { kind: "all" })).toEqual(DEFAULT_STATE);
    });
});
