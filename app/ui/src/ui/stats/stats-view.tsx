import type { StorageStatsDto } from "@rawr/types/StorageStatsDto";
import { useEffect, useRef, useState } from "react";
import type { Catalogue } from "../../lib/catalogue/catalogue";
import { buildHealth } from "../../lib/health/health";
import { statsHash, uploadOpen } from "../../lib/route";
import { serverState } from "../../lib/sync/sync";
import { formatNumber } from "../../lib/wording";
import { useApp } from "../app-context";
import { Icon } from "../icon";
import { StatusLine, useStatusLine } from "../status-line";
import { Moment } from "../time";
import { useStore } from "../use-store";
import { useTitle } from "../use-title";
import { Device } from "./device";
import { HealthSection } from "./health";
import { LibrarySection } from "./library";
import { Tooltip } from "./tooltip";
import { TotalsRow } from "./totals";
import { UploadDialog } from "./upload-dialog";

/** Stats: the totals, the library charts, the archive's health, this device and its sync, and the way to upload
 * works. */
export function StatsView({ catalogue }: { catalogue: Catalogue }) {
    const { router } = useApp();
    const address = useStore(router.routeStore);
    const { library } = catalogue;
    const storage = useStorageStats(library.snapshot);
    const { line, report } = useStatusLine();
    const sheet = useRef<HTMLElement>(null);
    // Opened from this page: closing goes back, so that Back does not open it again. Opened by its address: closing
    // replaces the address.
    const openedHere = useRef(false);
    const health = buildHealth(catalogue);
    useTitle("Stats: rawr");

    const openUpload = () => {
        openedHere.current = true;
        router.navigate(statsHash(true));
    };
    const closeUpload = () => {
        if (openedHere.current) router.back();
        else router.navigate(statsHash(false), { replace: true });
        openedHere.current = false;
    };

    return (
        <section id="insights" aria-labelledby="insights-title" ref={sheet}>
            <header>
                <h2 id="insights-title">Stats</h2>
                <small>
                    Index of <data value={library.count}>{formatNumber(library.count)}</data> works, built{" "}
                    <Moment seconds={library.generatedAt} />
                </small>
                <menu>
                    <li>
                        <button type="button" onClick={openUpload}>
                            <Icon name="export" />
                            <span>Upload works</span>
                        </button>
                    </li>
                </menu>
                <StatusLine id="insights-say" line={line} />
            </header>
            <TotalsRow totals={health.totals} storage={storage} />
            <LibrarySection catalogue={catalogue} report={report} />
            <HealthSection catalogue={catalogue} health={health} />
            <Device report={report} />
            <Tooltip root={sheet} />
            <UploadDialog open={uploadOpen(address)} onClose={closeUpload} />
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
