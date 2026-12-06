import { useEffect, useRef, useState } from "react";
import { listValues } from "../../lib/catalogue/facet-values";
import type { Facet } from "../../lib/catalogue/facets";
import { isRangeKey } from "../../lib/catalogue/facets";
import type { CatalogueState } from "../../lib/catalogue/query";
import { filterCount, pressValue, setRange } from "../../lib/catalogue/query";
import type { Day } from "../../lib/days";
import { formatNumber, plural } from "../../lib/wording";
import { Icon } from "../icon";
import { FACET_GROUPS } from "./facet-groups";
import { FacetValue } from "./facet-value";
import { RangeFields } from "./range-fields";
import type { Update } from "./use-catalogue-state";

interface Props {
    facet: Facet;
    counts: Uint32Array;
    state: CatalogueState;
    today: Day;
    onChange: Update;
}

export function FacetGroup({ facet, counts, state, today, onChange }: Props) {
    const group = FACET_GROUPS[facet.key];
    const chosen = filterCount(state, facet.key);
    const [open, setOpen] = useState(group.open || chosen > 0);
    // A value chosen from elsewhere (a tag in an entry, a quick view) opens its group.
    const [chosenBefore, setChosenBefore] = useState(chosen);
    if (chosen !== chosenBefore) {
        setChosenBefore(chosen);
        if (chosen > chosenBefore) setOpen(true);
    }
    const [expanded, setExpanded] = useState(false);
    const [filter, setFilter] = useState("");
    const choices = state.choices[facet.key];
    const list = listValues(facet, counts, choices, { top: group.top, expanded, filter });
    const largest = counts.reduce((most, count) => Math.max(most, count), 0);
    const rangeKey = isRangeKey(facet.key) ? facet.key : null;
    const finder = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (expanded) finder.current?.focus();
    }, [expanded]);

    return (
        <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
            <summary>
                <Icon name="down" />
                <span>{facet.label}</span>
                {facet.values.length > 0 && <small>{facet.mode === "all" ? "all of" : "any of"}</small>}
                <data value={chosen} hidden={chosen === 0}>
                    {chosen}
                </data>
            </summary>
            {group.find && (
                <label hidden={!expanded}>
                    {group.find}
                    <input
                        type="search"
                        placeholder="Type to narrow"
                        autoComplete="off"
                        value={filter}
                        onChange={(event) => setFilter(event.target.value)}
                        ref={finder}
                    />
                </label>
            )}
            {facet.values.length > 0 && (
                <ul>
                    {list.shown.map((index) => {
                        const value = facet.values[index]!;
                        return (
                            <FacetValue
                                key={value.key}
                                facet={facet.key}
                                value={value}
                                count={counts[index]!}
                                largest={largest}
                                choice={choices?.get(value.key) ?? null}
                                onPress={(leaveOut) =>
                                    onChange((current) => pressValue(current, facet.key, value.key, leaveOut))
                                }
                            />
                        );
                    })}
                    {expanded && list.more > 0 && (
                        <li>
                            <small>{plural(list.more, "more value")}: type to narrow</small>
                        </li>
                    )}
                    {list.shown.length === 0 && (
                        <li>
                            <small>Nothing here for this search.</small>
                        </li>
                    )}
                </ul>
            )}
            {group.top > 0 && (
                <p hidden={list.withWorks <= group.top && !expanded}>
                    <button
                        className="quiet"
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => {
                            setExpanded(!expanded);
                            setFilter("");
                        }}
                    >
                        {expanded ? "Show fewer" : `Show all ${formatNumber(list.withWorks)}`}
                    </button>
                </p>
            )}
            {facet.range && rangeKey !== null && (
                <RangeFields
                    label={facet.label}
                    kind={facet.range.kind}
                    hasValues={facet.values.length > 0}
                    range={state.ranges[rangeKey] ?? null}
                    today={today}
                    onChange={(change) =>
                        onChange((current) => setRange(current, rangeKey, change(current.ranges[rangeKey] ?? null)))
                    }
                />
            )}
        </details>
    );
}
