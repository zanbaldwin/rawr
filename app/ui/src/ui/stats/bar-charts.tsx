import type { CSSProperties } from "react";
import type { Health } from "../../lib/health/health";
import { PRE_AO3, yearBinLabel } from "../../lib/stats/years";
import { formatNumber, plural } from "../../lib/wording";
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

/** Stale works in progress, by the year of their last update. */
export function StaleYears({ stale, onJump }: { stale: Health["stale"]; onJump: Jump }) {
    const { all, since, years } = stale;
    const most = Math.max(0, ...years.map((year) => year.count));
    const ticks = years.flatMap(({ year }, index) =>
        index % 3 === 0 || index === years.length - 1 ? [{ column: index + 1, text: yearBinLabel(year) }] : [],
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
                            aria-label={`Last updated ${year === PRE_AO3 ? "before AO3" : `in ${year}`}: ${plural(count, "stale work")}`}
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
