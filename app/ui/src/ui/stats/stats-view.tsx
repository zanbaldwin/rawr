import { useRef } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { buildHealth } from "../../lib/health/health";
import { formatNumber } from "../../lib/wording";
import { StatusLine, useStatusLine } from "../status-line";
import { Moment } from "../time";
import { useTitle } from "../use-title";
import { Device } from "./device";
import { HealthSection } from "./health";
import { LibrarySection } from "./library";
import { Tooltip } from "./tooltip";
import { TotalsRow } from "./totals";

/** Stats: the totals, the library charts, the archive's health, and this device and its sync. */
export function StatsView({ catalogue }: { catalogue: Catalogue }) {
    const { library } = catalogue;
    const { line, report } = useStatusLine();
    const sheet = useRef<HTMLElement>(null);
    const health = buildHealth(catalogue);
    useTitle("Stats: rawr");

    return (
        <section id="insights" aria-labelledby="insights-title" ref={sheet}>
            <header>
                <h2 id="insights-title">Stats</h2>
                <small>
                    Index of <data value={library.count}>{formatNumber(library.count)}</data> works, built{" "}
                    <Moment seconds={library.generatedAt} />
                </small>
                <StatusLine id="insights-say" line={line} />
            </header>
            <TotalsRow totals={health.totals} storage={library.storage} />
            <LibrarySection catalogue={catalogue} report={report} />
            <HealthSection health={health} />
            <Device report={report} />
            <Tooltip root={sheet} />
        </section>
    );
}
