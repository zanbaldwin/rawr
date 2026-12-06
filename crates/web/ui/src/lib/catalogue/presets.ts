// The quick views: each includes a few facet values and sets a sort.
// Their names and notes are UI text and live with the UI.

import type { Catalogue } from "./catalogue";
import type { FacetKey } from "./facets";
import type { CatalogueState, Sort } from "./query";
import { clearFilters, countMatches, DEFAULT_STATE, setChoice } from "./query";

export interface Preset {
    key: "unread-long" | "stale" | "likely" | "recent" | "notice";
    choices: readonly { facet: FacetKey; value: string }[];
    sort: Sort;
}

export const PRESETS: readonly Preset[] = [
    {
        key: "unread-long",
        choices: [
            { facet: "status", value: "complete" },
            { facet: "read", value: "unread" },
            { facet: "length", value: "50k-100k" },
            { facet: "length", value: "100k-plus" },
        ],
        sort: "words",
    },
    { key: "stale", choices: [{ facet: "status", value: "stale" }], sort: "updated-old" },
    { key: "likely", choices: [{ facet: "archive", value: "likely" }], sort: "updated" },
    { key: "recent", choices: [{ facet: "updated", value: "30d" }], sort: "updated" },
    { key: "notice", choices: [{ facet: "archive", value: "notice" }], sort: "added" },
];

/** On when every one of its values is included, whatever else is chosen. */
export function presetOn(state: CatalogueState, preset: Preset): boolean {
    return preset.choices.every(({ facet, value }) => state.choices[facet]?.get(value) === "include");
}

/** Turns a preset off (its values go, and the sort goes back to best match, or newest without search words),
 * or on (it replaces every filter and sets its sort). */
export function togglePreset(state: CatalogueState, preset: Preset): CatalogueState {
    if (presetOn(state, preset)) {
        const off = preset.choices.reduce((next, { facet, value }) => setChoice(next, facet, value, null), state);
        return { ...off, sort: DEFAULT_STATE.sort };
    }
    const on = preset.choices.reduce(
        (next, { facet, value }) => setChoice(next, facet, value, "include"),
        clearFilters(state),
    );
    return { ...on, sort: preset.sort };
}

/** The works a preset shows on its own, with no search words and no hidden work. */
export function presetCount(catalogue: Catalogue, preset: Preset, hidden: Uint8Array): number {
    return countMatches(catalogue, togglePreset(DEFAULT_STATE, preset), hidden);
}
