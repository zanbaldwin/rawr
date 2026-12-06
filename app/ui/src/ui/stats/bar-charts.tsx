import type { CSSProperties } from "react";
import { startOfYear, yearOf } from "../../lib/days";
import type { Health, Month } from "../../lib/health/health";
import { formatLongMonth, formatNumber, plural } from "../../lib/wording";
import { Icon } from "../icon";
import { shareStyle } from "../share";
import { Time } from "../time";
import type { Jump } from "./health";

/** A label under the bars, at the bar of `column` (from 1). */
export interface Tick {
    column: number;
    text: string;
}

/** The labels under a row of bars. Decorative: each bar names itself. */
export function Axis({ bins, ticks }: { bins: number; ticks: readonly Tick[] }) {
    return (
        <p aria-hidden="true" style={{ "--bins": bins } as CSSProperties}>
            {ticks.map(({ column, text }) => (
                <span key={column} style={{ "--c": column } as CSSProperties}>
                    {text}
                </span>
            ))}
        </p>
    );
}

/** A year at each January, and the first month's year when its January is far off. */
function yearTicks(months: readonly Month[]): Tick[] {
    const ticks = months.flatMap(({ start }, index) =>
        start === startOfYear(yearOf(start)) ? [{ column: index + 1, text: String(yearOf(start)) }] : [],
    );
    const first = months[0];
    if (first && (ticks[0]?.column ?? Infinity) > 6) ticks.unshift({ column: 1, text: String(yearOf(first.start)) });
    return ticks;
}

/** Where the line of works held passes at each month, in the chart's 960 × 100 box. */
function heldPoints(months: readonly Month[]): [number, number][] {
    const total = months[months.length - 1]?.held ?? 0;
    return months.map(({ held }, index) => [
        Number((((index + 0.5) / months.length) * 960).toFixed(1)),
        Number((100 - (total > 0 ? (held / total) * 96 : 0)).toFixed(2)),
    ]);
}

interface GrowthProps {
    months: readonly Month[];
    /** Works added in the last 30 days. */
    added: number;
    onJump: Jump;
}

/** Archive growth: the line of works held over the bars of works added, on one time axis. */
export function Growth({ months, added, onJump }: GrowthProps) {
    const last = months[months.length - 1];
    const held = last?.held ?? 0;
    const busiest = Math.max(0, ...months.map((month) => month.count));
    const points = heldPoints(months);
    const line = points.map((point) => point.join(",")).join(" ");
    const first = months[0];
    return (
        <figure id="growth" aria-labelledby="growth-title">
            <figcaption>
                <h4 id="growth-title">Archive growth</h4>
                <small>works added to rawr</small>
                <output aria-live="off">
                    +<data value={added}>{formatNumber(added)}</data> in 30 days
                </output>
            </figcaption>
            <section aria-label="Works held, cumulative">
                <h5>
                    Works held <data value={held}>{formatNumber(held)} now</data>
                </h5>
                <svg
                    role="img"
                    viewBox="0 0 960 100"
                    preserveAspectRatio="none"
                    aria-label={
                        first && last
                            ? `Works held, from ${formatNumber(first.held)} in ${formatLongMonth(first.start)} to ${formatNumber(held)} in ${formatLongMonth(last.start)}.`
                            : "No works held yet."
                    }
                >
                    {[25, 50, 75].map((y) => (
                        <line key={y} x1="0" x2="960" y1={y} y2={y} />
                    ))}
                    {first && (
                        <>
                            <polygon points={`${points[0]![0]},100 ${line} ${points[points.length - 1]![0]},100`} />
                            <polyline points={line} />
                        </>
                    )}
                </svg>
            </section>
            <section aria-label="Works added each month">
                <h5>
                    Added each month <data value={busiest}>busiest month {formatNumber(busiest)}</data>
                </h5>
                <ol aria-label="Works added each month. Select a month to see its works.">
                    {months.map(({ start, count, state }) => (
                        <li key={start} style={shareStyle(count, busiest)}>
                            <button
                                type="button"
                                aria-label={`${formatLongMonth(start)}: ${plural(count, "work")} added`}
                                onClick={() => onJump(state)}
                            />
                        </li>
                    ))}
                </ol>
                <Axis bins={months.length} ticks={yearTicks(months)} />
            </section>
        </figure>
    );
}

/** Stale works in progress, by the year of their last update. */
export function StaleYears({ stale, onJump }: { stale: Health["stale"]; onJump: Jump }) {
    const { all, since, years } = stale;
    const most = Math.max(0, ...years.map((year) => year.count));
    const ticks = years.flatMap(({ year }, index) =>
        index % 3 === 0 || index === years.length - 1 ? [{ column: index + 1, text: String(year) }] : [],
    );
    return (
        <figure id="stale-years" aria-labelledby="stale-title">
            <figcaption>
                <h4 id="stale-title">Stale works in progress</h4>
                <small>by year of last update</small>
                <output aria-live="off">
                    <data value={all.count}>{formatNumber(all.count)}</data>
                </output>
            </figcaption>
            <ol aria-label="Stale works in progress by year of last update. Select a year to see its works.">
                {years.map(({ year, count, state }) => (
                    <li key={year} style={shareStyle(count, most)}>
                        <button
                            type="button"
                            aria-label={`Last updated in ${year}: ${plural(count, "stale work")}`}
                            onClick={() => onJump(state)}
                        />
                    </li>
                ))}
            </ol>
            <Axis bins={years.length} ticks={ticks} />
            <p>
                <span>
                    Not complete, and no update since <Time day={since} />.
                </span>
                <button type="button" onClick={() => onJump(all.state)}>
                    <Icon name="search" />
                    <span>Open the quick view</span>
                </button>
            </p>
        </figure>
    );
}
