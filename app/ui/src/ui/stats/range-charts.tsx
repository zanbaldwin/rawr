import type { CSSProperties, ReactNode } from "react";
import type { Facet } from "../../lib/catalogue/facets";
import type { RangeChart, YearOf } from "../../lib/stats/charts";
import { YEARS_OF } from "../../lib/stats/charts";
import { scaleOf } from "../../lib/stats/scale";
import type { ChartSelection, RangeKey } from "../../lib/stats/selection";
import { brush, pressBin, setYearOf } from "../../lib/stats/selection";
import { formatNumber } from "../../lib/wording";
import { useApp } from "../app-context";
import { ghostStyle } from "../share";
import type { Tick } from "./bar-charts";
import { Axis } from "./bar-charts";
import { ChartTable } from "./chart-table";
import { lengthBinText, lengthEdge } from "./chart-text";
import type { ChangeSelection } from "./library";
import { useBrush } from "./use-brush";

interface Props {
    id: string;
    title: string;
    /** What the bars count, or the switch between the dates they count. */
    note: ReactNode;
    /** What the chart counts by, for the list's name: "length". */
    noun: string;
    rangeKey: RangeKey;
    chart: RangeChart;
    /** By bin: the works that pass the other charts' choices. */
    matching: Uint32Array;
    /** By bin: the works in the library. */
    library: Uint32Array;
    selection: ChartSelection;
    change: ChangeSelection;
    /** What bin `bin` holds: "1k to 2k words". */
    binText: (bin: number) => string;
    ticks: readonly Tick[];
}

/** Bars over the library's ghost. A drag chooses a range; a press or Enter one bar; Shift extends the range. */
function BinsChart(props: Props) {
    const { id, title, note, noun, rangeKey, chart, matching, library, selection, change, binText, ticks } = props;
    const { chartSelection } = useApp();
    const { from, bins } = chart;
    const span = selection[rangeKey];
    const first = span ? span.first - from : -1;
    const last = span ? span.last - from : -1;
    const { fitted, top } = scaleOf(Math.max(0, ...matching), Math.max(0, ...library));
    const shown = matching.reduce((a, b) => a + b, 0);
    const labels = Array.from({ length: bins }, (_, bin) => binText(bin));
    const press = (bin: number, extend: boolean) =>
        change((current) => pressBin(current, rangeKey, from + bin, extend));
    const handlers = useBrush({
        bins,
        save: () => {
            const saved = chartSelection.get();
            return () => change(() => saved);
        },
        onBrush: (anchor, at, settled) =>
            change((current) => brush(current, rangeKey, from + anchor, from + at), settled),
        onPress: press,
    });
    return (
        <figure id={id} aria-labelledby={`${id}-title`} data-scale={fitted ? "fitted" : "library"}>
            <figcaption>
                <h4 id={`${id}-title`}>{title}</h4>
                {note}
                <output aria-live="off">
                    <data value={shown}>{formatNumber(shown)}</data> shown{fitted ? " · scale fitted" : ""}
                </output>
            </figcaption>
            <ol
                aria-label={`Works by ${noun}. Select a bar, or Shift and select to extend a range.`}
                style={{ "--bins": bins, "--b0": first, "--b1": last } as CSSProperties}
                {...handlers}
            >
                {labels.map((label, bin) => (
                    <li key={label} style={ghostStyle(matching[bin]!, library[bin]!, top)}>
                        <button
                            type="button"
                            aria-pressed={bin >= first && bin <= last}
                            aria-label={`${label}: ${formatNumber(matching[bin]!)} of ${formatNumber(library[bin]!)} works`}
                            // A pointer press is the brush's; a click with no pointer is Enter or Space.
                            onClick={(event) => {
                                if (event.detail === 0) press(bin, event.shiftKey);
                            }}
                        />
                    </li>
                ))}
            </ol>
            <small aria-hidden="true">{formatNumber(Math.round(top))} works</small>
            <Axis bins={bins} ticks={ticks} />
            <ChartTable
                head={title}
                labels={labels}
                matching={matching}
                library={library}
                chosen={(bin) => bin >= first && bin <= last}
            />
        </figure>
    );
}

type ChartProps = Pick<Props, "chart" | "matching" | "library" | "selection" | "change">;

/** The bins with a label under them: the start of each log step that reads as a round number. */
const LENGTH_TICKS: readonly Tick[] = [0, 2, 4, 5, 7, 8].map((bin) => ({ column: bin + 1, text: lengthEdge(bin) }));

export function LengthChart(props: ChartProps) {
    return (
        <BinsChart
            {...props}
            id="by-length"
            title="Length"
            note={<small>in words, log scale · drag to select</small>}
            noun="length"
            rangeKey="length"
            binText={lengthBinText}
            ticks={LENGTH_TICKS}
        />
    );
}

const YEAR_OF_TEXT: Readonly<Record<YearOf, string>> = { published: "published", added: "added to rawr" };

/** Every year in a short span; in a long one every fourth, and the last. */
function yearTicks({ from, bins }: RangeChart): Tick[] {
    return Array.from({ length: bins }, (_, bin) => bin)
        .filter((bin) => bins < 10 || (bin % 4 === 0 && bin < bins - 2) || bin === bins - 1)
        .map((bin) => ({ column: bin + 1, text: String(from + bin) }));
}

/** `facet`: the catalogue's facet of the date counted, whose name the bars use. */
export function YearChart({ facet, ...props }: ChartProps & { facet: Facet }) {
    const { chart, selection, change } = props;
    return (
        <BinsChart
            {...props}
            id="by-year"
            title="Year"
            note={
                <menu aria-label="Year of">
                    {YEARS_OF.map((yearOf) => (
                        <li key={yearOf}>
                            <button
                                type="button"
                                aria-pressed={selection.yearOf === yearOf}
                                onClick={() => change((current) => setYearOf(current, yearOf))}
                            >
                                {YEAR_OF_TEXT[yearOf]}
                            </button>
                        </li>
                    ))}
                </menu>
            }
            noun="year"
            rangeKey="year"
            binText={(bin) => `${facet.label} in ${chart.from + bin}`}
            ticks={yearTicks(chart)}
        />
    );
}
