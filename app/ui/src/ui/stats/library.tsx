import { useEffect, useRef } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { recount } from "../../lib/stats/recount";
import type { ChartSelection } from "../../lib/stats/selection";
import { hasChoice } from "../../lib/stats/selection";
import { formatNumber, plural } from "../../lib/wording";
import { useApp } from "../app-context";
import type { Report } from "../status-line";
import { useStore } from "../use-store";
import { FandomChart } from "./fandom-chart";
import { LibraryHead } from "./library-head";
import { RatingChart, StackChart } from "./pick-charts";
import { LengthChart, YearChart } from "./range-charts";

/** Changes the chart selection as it is when the change runs. `settled`, as it is unless the change is a frame of a
 * drag: the change ends a gesture, so the status line says the new count. */
export type ChangeSelection = (change: (selection: ChartSelection) => ChartSelection, settled?: boolean) => void;

function countText(matched: number, visible: number, chosen: boolean): string {
    return chosen ? `${formatNumber(matched)} of ${plural(visible, "work")}` : plural(matched, "work");
}

/** Library: the linked charts. A choice in one chart filters the others; the hatching is the library less the hidden
 * works, which the charts leave out as the catalogue does. `report`: the page's status line. */
export function LibrarySection({ catalogue, report }: { catalogue: Catalogue; report: Report }) {
    const { chartSelection, chartLibraryStore } = useApp();
    const selection = useStore(chartSelection);
    const library = useStore(chartLibraryStore);
    const counts = library && recount(library, selection);
    // Said once the new counts show.
    const toSay = useRef(false);
    useEffect(() => {
        if (!toSay.current || !library || !counts) return;
        toSay.current = false;
        report(countText(counts.matched, library.visible, hasChoice(selection)));
    });
    if (!library || !counts) return null;

    const change: ChangeSelection = (next, settled = true) => {
        const before = chartSelection.get();
        chartSelection.set(next(before));
        if (!settled) return;
        if (chartSelection.get() !== before) toSay.current = true;
        // Nothing changed, so the counts on show are the new ones.
        else report(countText(counts.matched, library.visible, hasChoice(before)));
    };
    const { columns } = library;
    const { picks } = columns;
    const shared = { selection, change };
    return (
        <section id="stats" aria-labelledby="stats-title">
            <LibraryHead catalogue={catalogue} library={library} counts={counts} {...shared} />
            <section id="charts" aria-label="Linked charts: a choice in one chart filters the others">
                <LengthChart chart={columns.length} matching={counts.length} library={library.length} {...shared} />
                <YearChart
                    facet={catalogue.facets[selection.yearOf]}
                    chart={columns.years[selection.yearOf]}
                    matching={counts.year}
                    library={library.years[selection.yearOf]}
                    {...shared}
                />
                <RatingChart
                    chart={picks.rating}
                    matching={counts.picks.rating}
                    library={library.picks.rating}
                    {...shared}
                />
                <FandomChart
                    chart={picks.fandom}
                    matching={counts.picks.fandom}
                    library={library.picks.fandom}
                    {...shared}
                />
                <StackChart
                    id="by-status"
                    pickKey="status"
                    title="Status"
                    note="stale: no update for 2 years"
                    chart={picks.status}
                    matching={counts.picks.status}
                    library={library.picks.status}
                    {...shared}
                />
                <StackChart
                    id="by-reading"
                    pickKey="read"
                    title="Read state"
                    chart={picks.read}
                    matching={counts.picks.read}
                    library={library.picks.read}
                    {...shared}
                />
            </section>
        </section>
    );
}
