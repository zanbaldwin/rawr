import type { StorageStatsDto } from "@rawr/types/StorageStatsDto";
import type { ReactNode } from "react";
import { Fragment } from "react";
import type { Totals } from "../../lib/health/health";
import { formatBytes, formatCompact, formatNumber } from "../../lib/wording";

interface Props {
    totals: Totals;
    /** `null` until the server says. */
    storage: StorageStatsDto | null;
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
        ["compressed, all files on disk", storage ? formatBytes(storage.file_size) : "—"],
        ["decompressed, all versions", storage ? formatBytes(storage.content_size) : "—"],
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
