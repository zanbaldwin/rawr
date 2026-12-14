import type { ReactNode } from "react";
import { Fragment } from "react";
import type { Totals } from "../../lib/health/health";
import type { Library } from "../../lib/library/library";
import { formatBytes, formatCompact, formatNumber } from "../../lib/wording";

interface Props {
    totals: Totals;
    storage: Library["storage"];
}

/** One row of figures at the top of the sheet. They count the whole archive. */
export function TotalsRow({ totals, storage }: Props) {
    const { works, read, versions, words, fandoms, authors } = totals;
    const figures: readonly [string, ReactNode][] = [
        ["works held", formatNumber(works)],
        ["versions held", formatNumber(versions)],
        [
            "words",
            <data key="words" value={words}>
                {formatCompact(words)}
            </data>,
        ],
        [
            "read",
            <>
                {formatNumber(read)}
                <small>{works > 0 ? Math.round((read / works) * 100) : 0}%</small>
            </>,
        ],
        ["unread", formatNumber(works - read)],
        [
            "fandoms / authors",
            <>
                {formatNumber(fandoms)}
                <small>/ {formatNumber(authors)}</small>
            </>,
        ],
        ["compressed, all files on disk", formatBytes(storage.compressed)],
        ["decompressed, all versions", formatBytes(storage.decompressed)],
    ];
    return (
        <dl id="totals" aria-label="Totals">
            {figures.map(([label, value]) => (
                <Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                </Fragment>
            ))}
        </dl>
    );
}
