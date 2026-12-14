import type { StorageStatsDto } from "@rawr/types/StorageStatsDto";
import { useEffect, useRef, useState } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { buildHealth } from "../../lib/health/health";
import { serverState } from "../../lib/sync/sync";
import { formatNumber } from "../../lib/wording";
import { useApp } from "../app-context";
import { StatusLine, useStatusLine } from "../status-line";
import { Moment } from "../time";
import { useStore } from "../use-store";
import { useTitle } from "../use-title";
import { Device } from "./device";
import { HealthSection } from "./health";
import { LibrarySection } from "./library";
import { Tooltip } from "./tooltip";
import { TotalsRow } from "./totals";

/** Stats: the totals, the library charts, the archive's health, and this device and its sync. */
export function StatsView({ catalogue }: { catalogue: Catalogue }) {
    const { library } = catalogue;
    const storage = useStorageStats(library.snapshot);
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
            <TotalsRow totals={health.totals} storage={storage} />
            <LibrarySection catalogue={catalogue} report={report} />
            <HealthSection health={health} />
            <Device report={report} />
            <Tooltip root={sheet} />
        </section>
    );
}

/** The library's sizes, which only the server knows. Asked again when the server comes back, and when the index
 * changes: an upload or a scan changes the sizes too. */
function useStorageStats(snapshot: string): StorageStatsDto | null {
    const { api, sync } = useApp();
    const reachable = serverState(useStore(sync.syncStore)) === "reachable";
    const [storage, setStorage] = useState<StorageStatsDto | null>(null);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new snapshot means new sizes, so it asks again.
    useEffect(() => {
        if (!reachable) return;
        let current = true;
        void api.storage().then((result) => {
            if (current && result.kind === "ok") setStorage(result.value);
        });
        return () => {
            current = false;
        };
    }, [api, reachable, snapshot]);
    return storage;
}
