// The filters in force, as the removable buttons over the results.

import { assertNever } from "../result";
import type { FacetKey, RangeFacetKey } from "./facets";
import { FACET_KEYS, isRangeKey } from "./facets";
import type { Preset } from "./presets";
import { PRESETS, presetOn, togglePreset } from "./presets";
import type { CatalogueState, Choice, Range } from "./query";
import { setChoice, setRange, setText } from "./query";
import { searchTerms } from "./search";

export type Applied =
    | { kind: "words"; text: string }
    | { kind: "preset"; preset: Preset }
    | { kind: "value"; facet: FacetKey; value: string; choice: Choice }
    | { kind: "values"; facet: FacetKey; choice: Choice; values: readonly string[] }
    | { kind: "range"; facet: RangeFacetKey; range: Range }
    | { kind: "all" };

/** From this many values with the same choice, a facet's values fold into one filter. */
const FOLD = 6;

/** In the order the page shows them: the search words, each quick view that is on (its own values stay under its
 * filter), then each facet's values and range. "All works" stands alone, when nothing else is applied. */
export function appliedFilters(state: CatalogueState): Applied[] {
    const applied: Applied[] = [];
    if (searchTerms(state.text).length > 0) applied.push({ kind: "words", text: state.text.trim() });
    const presets = PRESETS.filter((preset) => presetOn(state, preset));
    const inPreset = new Set(
        presets.flatMap((preset) => preset.choices.map(({ facet, value }) => `${facet}:${value}`)),
    );
    for (const preset of presets) applied.push({ kind: "preset", preset });
    for (const facet of FACET_KEYS) {
        const picked: Record<Choice, string[]> = { include: [], exclude: [] };
        for (const [value, choice] of state.choices[facet] ?? []) {
            if (!inPreset.has(`${facet}:${value}`)) picked[choice].push(value);
        }
        for (const choice of ["include", "exclude"] as const) {
            const values = picked[choice];
            if (values.length >= FOLD) applied.push({ kind: "values", facet, choice, values });
            else for (const value of values) applied.push({ kind: "value", facet, value, choice });
        }
        if (isRangeKey(facet)) {
            const range = state.ranges[facet];
            if (range) applied.push({ kind: "range", facet, range });
        }
    }
    if (applied.length === 0 && state.browseAll) applied.push({ kind: "all" });
    return applied;
}

export function removeApplied(state: CatalogueState, applied: Applied): CatalogueState {
    switch (applied.kind) {
        case "words":
            return setText(state, "");
        case "preset":
            return togglePreset(state, applied.preset);
        case "value":
            return setChoice(state, applied.facet, applied.value, null);
        case "values":
            return applied.values.reduce((next, value) => setChoice(next, applied.facet, value, null), state);
        case "range":
            return setRange(state, applied.facet, null);
        case "all":
            return { ...state, browseAll: false };
        default:
            return assertNever(applied);
    }
}
