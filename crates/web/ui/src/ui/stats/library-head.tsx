import { useEffect, useRef } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { catalogueHash } from "../../lib/catalogue/catalogue-url";
import type { ChartColumns } from "../../lib/stats/charts";
import { PICK_KEYS } from "../../lib/stats/charts";
import type { ChartLibrary, Recount } from "../../lib/stats/recount";
import type { ChartKey, ChartSelection } from "../../lib/stats/selection";
import { clearChart, clearCharts, isPicked, selectionState } from "../../lib/stats/selection";
import { formatNumber } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { lengthSpanText } from "./chart-text";
import type { ChangeSelection } from "./library";

interface Chip {
    key: ChartKey;
    /** The small heading: which chart. */
    kind: string;
    text: string;
}

/** One slip for each chart with a choice, in page order. */
function chipsOf({ facets }: Catalogue, columns: ChartColumns, selection: ChartSelection): Chip[] {
    const chips: Chip[] = [];
    if (selection.length) {
        chips.push({ key: "length", kind: facets.length.label, text: lengthSpanText(selection.length) });
    }
    if (selection.year) {
        const { first, last } = selection.year;
        const text = first === last ? `${first}` : `${first}–${last}`;
        chips.push({ key: "year", kind: facets[selection.yearOf].label, text });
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
        chips.push({
            key,
            kind: facets[key].label,
            text: key === "status" || key === "read" ? text.toLowerCase() : text,
        });
    }
    return chips;
}

const chipId = (key: ChartKey) => `stats-chip-${key}`;

interface Props {
    catalogue: Catalogue;
    library: ChartLibrary;
    counts: Recount;
    selection: ChartSelection;
    change: ChangeSelection;
}

/** The head of the charts: the count, the choices as removable slips, and the way to the catalogue. */
export function LibraryHead({ catalogue, library, counts, selection, change }: Props) {
    const { router, chartSelection, chartLibraryStore } = useApp();
    const { matched } = counts;
    const { visible } = library;
    const hiddenCount = catalogue.library.count - visible;
    const chips = chipsOf(catalogue, library.columns, selection);
    // A removed slip takes the focus with it: give it to the slip in its place, the one before, or the heading.
    const focusNext = useRef<string | null>(null);
    useEffect(() => {
        if (focusNext.current === null) return;
        document.getElementById(focusNext.current)?.focus();
        focusNext.current = null;
    });
    const remove = (key: ChartKey, at: number) => {
        const rest = chips.filter((chip) => chip.key !== key);
        const next = rest[Math.min(at, rest.length - 1)];
        focusNext.current = next ? chipId(next.key) : "stats-title";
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
                {chips.length > 0 ? ` of ${formatNumber(visible)} works` : matched === 1 ? " work" : " works"}
            </p>
            <menu id="stats-chips" aria-label="Chart choices" hidden={chips.length === 0}>
                {chips.map(({ key, kind, text }, at) => (
                    <li key={key}>
                        <button
                            type="button"
                            id={chipId(key)}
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
                        hidden={chips.length < 2}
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
                        hidden={chips.length === 0}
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
