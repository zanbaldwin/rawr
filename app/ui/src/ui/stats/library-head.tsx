import { useEffect, useRef } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { catalogueHash } from "../../lib/catalogue/catalogue-url";
import type { ChartColumns } from "../../lib/stats/charts";
import { PICK_KEYS } from "../../lib/stats/charts";
import type { ChartLibrary, Recount } from "../../lib/stats/recount";
import type { ChartKey, ChartSelection } from "../../lib/stats/selection";
import { clearChart, clearCharts, isPicked, selectionState } from "../../lib/stats/selection";
import { yearBinLabel } from "../../lib/stats/years";
import { formatNumber } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { lengthSpanText } from "./chart-text";
import type { ChangeSelection } from "./library";

interface ChartFilter {
    key: ChartKey;
    /** The small heading: which chart. */
    kind: string;
    text: string;
}

/** One filter for each chart with a choice, in page order. */
function filtersOf({ facets }: Catalogue, columns: ChartColumns, selection: ChartSelection): ChartFilter[] {
    const filters: ChartFilter[] = [];
    if (selection.length) {
        filters.push({ key: "length", kind: facets.length.label, text: lengthSpanText(selection.length) });
    }
    if (selection.year) {
        const { first, last } = selection.year;
        const text = first === last ? yearBinLabel(first) : `${yearBinLabel(first)}–${yearBinLabel(last)}`;
        filters.push({ key: "year", kind: facets.published.label, text });
    }
    for (const key of PICK_KEYS) {
        const keys = selection.picked[key];
        if (keys.size === 0) continue;
        const picked = columns.picks[key].bins.filter((bin) => isPicked(selection, key, bin));
        // A choice can outlast its bin when the library changes: then its values name it.
        const names = picked.length > 0 ? picked.map((bin) => bin.label) : [...keys];
        const text =
            key === "fandom" && names.length > 2
                ? `${names[0]}, ${names[1]} and ${names.length - 2} more`
                : names.join(", ");
        filters.push({
            key,
            kind: facets[key].label,
            text: key === "status" || key === "read" ? text.toLowerCase() : text,
        });
    }
    return filters;
}

const filterId = (key: ChartKey) => `stats-filter-${key}`;

interface Props {
    catalogue: Catalogue;
    library: ChartLibrary;
    counts: Recount;
    selection: ChartSelection;
    change: ChangeSelection;
}

/** The head of the charts: the count, the choices as removable filters, and the way to the catalogue. */
export function LibraryHead({ catalogue, library, counts, selection, change }: Props) {
    const { router, chartSelection, chartLibraryStore } = useApp();
    const { matched } = counts;
    const { visible } = library;
    const hiddenCount = catalogue.library.count - visible;
    const filters = filtersOf(catalogue, library.columns, selection);
    // A removed filter takes the focus with it: give it to the filter in its place, the one before, or the heading.
    const focusNext = useRef<string | null>(null);
    useEffect(() => {
        if (focusNext.current === null) return;
        document.getElementById(focusNext.current)?.focus();
        focusNext.current = null;
    });
    const remove = (key: ChartKey, at: number) => {
        const rest = filters.filter((filter) => filter.key !== key);
        const next = rest[Math.min(at, rest.length - 1)];
        focusNext.current = next ? filterId(next.key) : "stats-title";
        change((current) => clearChart(current, key));
    };
    const showWorks = () => {
        const latest = chartLibraryStore.get();
        if (!latest) return;
        router.navigate(catalogueHash(selectionState(catalogue.facets, latest, chartSelection.get()), null));
    };
    return (
        <header>
            <hgroup>
                <h3 id="stats-title" tabIndex={-1}>
                    Library
                </h3>
                <p>
                    Select a bar, a cell or a row, or drag across the bars for a range. Each choice filters the other
                    charts. Hatching is the whole library.
                </p>
            </hgroup>
            {/* Not a live region: it changes with each frame of a drag. The status line says the count once a gesture
                ends. */}
            <p id="stats-count">
                <data value={matched}>{formatNumber(matched)}</data>
                {filters.length > 0 ? ` of ${formatNumber(visible)} works` : matched === 1 ? " work" : " works"}
            </p>
            <menu id="stats-filters" aria-label="Chart choices" hidden={filters.length === 0}>
                {filters.map(({ key, kind, text }, at) => (
                    <li key={key}>
                        <button
                            type="button"
                            id={filterId(key)}
                            aria-label={`Remove ${kind}: ${text}`}
                            onClick={() => remove(key, at)}
                        >
                            <small>{kind}</small>
                            <span>{text}</span>
                            <Icon name="x" />
                        </button>
                    </li>
                ))}
            </menu>
            <menu id="stats-go">
                <li>
                    <button
                        className="quiet"
                        type="button"
                        id="stats-reset"
                        hidden={filters.length < 2}
                        onClick={() => {
                            focusNext.current = "stats-title";
                            change(clearCharts);
                        }}
                    >
                        <Icon name="refresh" />
                        <span>Reset all</span>
                    </button>
                </li>
                <li>
                    <button
                        className="primary"
                        type="button"
                        id="stats-show"
                        hidden={filters.length === 0}
                        disabled={matched === 0}
                        onClick={showWorks}
                    >
                        <Icon name="search" />
                        <span>
                            Show {matched === 1 ? "this" : "these"} <data value={matched}>{formatNumber(matched)}</data>{" "}
                            {matched === 1 ? "work" : "works"} in the catalogue
                        </span>
                    </button>
                </li>
            </menu>
            <p id="stats-hidden">
                <Icon name="eye" />
                <span>
                    {hiddenCount === 0 ? (
                        "Works you hide are left out, as they are from the catalogue’s counts."
                    ) : (
                        <>
                            <data value={hiddenCount}>{formatNumber(hiddenCount)}</data>{" "}
                            {hiddenCount === 1 ? "hidden work is" : "hidden works are"} left out, as they are from the
                            catalogue’s counts.
                        </>
                    )}
                </span>
            </p>
        </header>
    );
}
