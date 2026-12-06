import { useEffect, useRef } from "react";
import type { Applied } from "../../lib/catalogue/applied";
import { appliedFilters, removeApplied } from "../../lib/catalogue/applied";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import type { CatalogueState } from "../../lib/catalogue/query";
import { clearAll } from "../../lib/catalogue/query";
import { assertNever } from "../../lib/result";
import { formatRange } from "../../lib/wording";
import { Icon } from "../icon";
import { PRESET_TEXT } from "./preset-text";
import type { Change, Update } from "./use-catalogue-state";

interface Props {
    catalogue: Catalogue;
    state: CatalogueState;
    onChange: Update;
}

interface FilterSlip {
    key: string;
    /** The small heading: what kind of filter. */
    kind: string;
    text: string;
    label: string;
    title?: string;
    state?: "include" | "exclude";
    preset?: true;
}

function slipOf(catalogue: Catalogue, applied: Applied): FilterSlip {
    switch (applied.kind) {
        case "words":
            return {
                key: "words",
                kind: "words",
                text: `“${applied.text}”`,
                label: `Remove the search for ${applied.text}`,
            };
        case "preset": {
            const { label } = PRESET_TEXT[applied.preset.key];
            const values = applied.preset.choices.map(({ facet, value }) => {
                const { label: name, values, index } = catalogue.facets[facet];
                return `${name}: ${values[index.get(value)!]!.label}`;
            });
            return {
                key: `preset:${applied.preset.key}`,
                kind: "view",
                text: label,
                label: `Remove the quick view ${label}`,
                title: values.join("\n"),
                preset: true,
            };
        }
        case "value": {
            const facet = catalogue.facets[applied.facet];
            const name = facet.values[facet.index.get(applied.value)!]!.label;
            const not = applied.choice === "exclude";
            return {
                key: `${applied.facet}:${applied.value}`,
                kind: `${facet.label}${not ? " · not" : ""}`,
                text: name,
                label: `Remove: ${facet.label} ${not ? "not " : ""}${name}`,
                state: applied.choice,
            };
        }
        case "values": {
            const facet = catalogue.facets[applied.facet];
            const names = applied.values.map((value) => facet.values[facet.index.get(value)!]!.label).join(", ");
            const not = applied.choice === "exclude";
            return {
                key: `${applied.facet}:${applied.choice}`,
                kind: `${facet.label}${not ? " · not" : ""}`,
                text: `${facet.mode === "all" ? "all" : "any"} of ${applied.values.length}`,
                label: `Remove: ${facet.label} ${not ? "not " : ""}${names}`,
                title: names,
                state: applied.choice,
            };
        }
        case "range": {
            const facet = catalogue.facets[applied.facet];
            const text = formatRange(facet.range!.kind, applied.range);
            return { key: `range:${applied.facet}`, kind: facet.label, text, label: `Remove: ${facet.label} ${text}` };
        }
        case "all":
            return { key: "all", kind: "showing", text: "All works", label: "Back to the drawers" };
        default:
            return assertNever(applied);
    }
}

/** The filters in force, one removable slip each. */
export function AppliedFilters({ catalogue, state, onChange }: Props) {
    const menu = useRef<HTMLMenuElement>(null);
    /** Where the removed slip was, and the state it was removed from. */
    const removed = useRef<{ at: number; from: CatalogueState } | null>(null);
    const applied = appliedFilters(state);
    // A removed slip takes the focus with it: give it to the slip now in its place, the one before, or the search.
    useEffect(() => {
        if (removed.current === null || removed.current.from === state) return;
        const { at } = removed.current;
        removed.current = null;
        const slips = menu.current?.querySelectorAll<HTMLElement>("li > button") ?? [];
        const target = applied.length === 0 ? null : slips[Math.min(at, applied.length - 1)];
        (target ?? document.getElementById("q"))?.focus();
    });
    const change = (next: Change, at: number) => {
        removed.current = { at, from: state };
        onChange(next);
    };
    const only = applied.length === 1 && applied[0]!.kind === "preset" ? PRESET_TEXT[applied[0]!.preset.key] : null;
    return (
        <menu id="applied" aria-label="Applied filters" hidden={applied.length === 0} ref={menu}>
            {applied.map((filter, at) => {
                const slip = slipOf(catalogue, filter);
                return (
                    <li key={slip.key}>
                        <button
                            type="button"
                            data-state={slip.state}
                            data-kind={slip.preset ? "preset" : undefined}
                            aria-label={slip.label}
                            title={slip.title}
                            onClick={() => change((current) => removeApplied(current, filter), at)}
                        >
                            <small>{slip.kind}</small>
                            <span>{slip.text}</span>
                            <Icon name="x" />
                        </button>
                    </li>
                );
            })}
            {only && !only.estimate && (
                <li>
                    <small>{only.note}</small>
                </li>
            )}
            {applied.length > 1 && (
                <li>
                    <button className="quiet" type="button" onClick={() => change(clearAll, 0)}>
                        Clear all
                    </button>
                </li>
            )}
        </menu>
    );
}
