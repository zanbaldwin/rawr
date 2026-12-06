import type { PickChart } from "../../lib/stats/charts";
import { scaleOf } from "../../lib/stats/scale";
import type { ChartSelection } from "../../lib/stats/selection";
import { isPicked, pressPick } from "../../lib/stats/selection";
import { formatNumber } from "../../lib/wording";
import { inkOf } from "../catalogue/facet-value";
import { ghostStyle, shareStyle } from "../share";
import { ChartTable } from "./chart-table";
import type { ChangeSelection } from "./library";

interface Props {
    chart: PickChart;
    /** By bin: the works that pass the other charts' choices. */
    matching: Uint32Array;
    /** By bin: the works in the library. */
    library: Uint32Array;
    selection: ChartSelection;
    change: ChangeSelection;
}

/** Ratings: one bar each over the library's ghost, named in words, in the ink of its stamp. */
export function RatingChart({ chart, matching, library, selection, change }: Props) {
    const { fitted, top } = scaleOf(Math.max(0, ...matching), Math.max(0, ...library));
    return (
        <figure id="by-rating" aria-labelledby="by-rating-title" data-scale={fitted ? "fitted" : "library"}>
            <figcaption>
                <h4 id="by-rating-title">Rating</h4>
                <small>select to filter</small>
            </figcaption>
            <menu aria-label="Ratings">
                {chart.bins.map((bin, index) => {
                    const picked = isPicked(selection, "rating", bin);
                    // A rating that no work has, such as an unknown one, takes no room.
                    if (library[index] === 0 && !picked) return null;
                    return (
                        <li key={bin.title}>
                            <button
                                type="button"
                                {...inkOf("rating", bin.keys[0]!)}
                                aria-pressed={picked}
                                aria-label={`${bin.title}: ${formatNumber(matching[index]!)} of ${formatNumber(library[index]!)} works`}
                                style={ghostStyle(matching[index]!, library[index]!, top)}
                                onClick={() => change((current) => pressPick(current, "rating", bin))}
                            >
                                <span>{bin.label}</span>
                                <span />
                                <data value={matching[index]}>{formatNumber(matching[index]!)}</data>
                            </button>
                        </li>
                    );
                })}
            </menu>
            <ChartTable
                head="Rating"
                labels={chart.bins.map((bin) => bin.title)}
                matching={matching}
                library={library}
                chosen={(index) => isPicked(selection, "rating", chart.bins[index]!)}
            />
        </figure>
    );
}

interface StackProps extends Props {
    id: string;
    pickKey: "status" | "read";
    title: string;
    note?: string;
}

/** Status or read state: a stacked bar on a track as long as the library, and a legend that chooses. */
export function StackChart({ id, pickKey, title, note, chart, matching, library, selection, change }: StackProps) {
    const whole = library.reduce((a, b) => a + b, 0);
    const { fitted, top } = scaleOf(
        matching.reduce((a, b) => a + b, 0),
        whole,
    );
    const anyPicked = selection.picked[pickKey].size > 0;
    const parts = chart.bins.map((bin, index) => `${formatNumber(matching[index]!)} ${bin.label.toLowerCase()}`);
    return (
        <figure id={id} aria-labelledby={`${id}-title`} data-scale={fitted ? "fitted" : "library"}>
            <figcaption>
                <h4 id={`${id}-title`}>{title}</h4>
                {note && <small>{note}</small>}
            </figcaption>
            <p role="img" aria-label={`${title}: ${parts.join(", ")}, out of ${formatNumber(whole)} works.`}>
                {chart.bins.map((bin, index) => (
                    <span
                        key={bin.title}
                        {...inkOf(pickKey, bin.keys[0]!)}
                        data-state={anyPicked && !isPicked(selection, pickKey, bin) ? "off" : undefined}
                        style={shareStyle(matching[index]!, top)}
                    />
                ))}
            </p>
            <menu aria-label={title}>
                {chart.bins.map((bin, index) => (
                    <li key={bin.title}>
                        <button
                            type="button"
                            {...inkOf(pickKey, bin.keys[0]!)}
                            aria-pressed={isPicked(selection, pickKey, bin)}
                            aria-label={`${bin.label}: ${formatNumber(matching[index]!)} of ${formatNumber(library[index]!)} works`}
                            onClick={() => change((current) => pressPick(current, pickKey, bin))}
                        >
                            <span>{bin.label}</span>
                            <data value={matching[index]}>{formatNumber(matching[index]!)}</data>
                        </button>
                    </li>
                ))}
            </menu>
            <ChartTable
                head={title}
                labels={chart.bins.map((bin) => bin.label)}
                matching={matching}
                library={library}
                chosen={(index) => isPicked(selection, pickKey, chart.bins[index]!)}
            />
        </figure>
    );
}
