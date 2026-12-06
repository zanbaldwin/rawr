import type { ScanStatusDto } from "@rawr/types/ScanStatusDto";
import { useEffect } from "react";
import { serverState } from "../../lib/sync/sync";
import { describeFailure, formatClock, formatDuration, formatNumber, plural } from "../../lib/wording";
import { useApp } from "../app-context";
import { NEEDS_SERVER } from "../entry/get-work";
import { Icon } from "../icon";
import { useSay } from "../said";
import { Moment } from "../time";
import { useStore } from "../use-store";

/** The library scan: the server reads each file on disk again, for works that another machine wrote there. */
export function ScanCard() {
    const { scan, sync } = useApp();
    // App-level: a scan can end after this page has gone.
    const say = useSay();
    const { status, failure } = useStore(scan.scanStore);
    const server = serverState(useStore(sync.syncStore));
    const running = status?.running === true;

    useEffect(() => {
        if (server === "reachable") void scan.load();
    }, [scan, server]);

    const rescan = async () => {
        await scan.start();
        const latest = scan.scanStore.get();
        if (latest.failure) say(`Couldn’t scan the library: ${describeFailure(latest.failure)}.`);
        else if (latest.status) say(`The scan finished: ${plural(latest.status.changed, "file")} changed.`);
    };

    return (
        <section id="scan" aria-labelledby="scan-title" aria-busy={running}>
            <h4 id="scan-title">Library scan</h4>
            {status ? (
                <Status status={status} />
            ) : server === "offline" ? (
                <p>The library server isn’t answering. The scan shows here when it is back.</p>
            ) : (
                !failure && <p>Asking the server…</p>
            )}
            {failure && (status || server !== "offline") && (
                <p data-state="failed">
                    {status ? "This may be out of date" : "Couldn’t read the scan"}: {describeFailure(failure)}.
                </p>
            )}
            {status && (
                <dl>
                    <dt>Files discovered</dt>
                    <dd>{formatNumber(status.discovered)}</dd>
                    <dt>Processed</dt>
                    <dd>{formatNumber(status.processed)}</dd>
                    <dt>Changed</dt>
                    <dd>{formatNumber(status.changed)}</dd>
                    <dt>Errors</dt>
                    <dd data-status={status.errors > 0 ? "errors" : undefined}>{formatNumber(status.errors)}</dd>
                </dl>
            )}
            <menu>
                <li>
                    <button
                        type="button"
                        disabled={running || server !== "reachable"}
                        title={server === "reachable" ? "Read each file on disk again" : NEEDS_SERVER}
                        onClick={() => void rescan()}
                    >
                        <Icon name="refresh" />
                        <span>{running ? "Scanning…" : "Rescan library"}</span>
                    </button>
                </li>
            </menu>
        </section>
    );
}

function Status({ status }: { status: ScanStatusDto }) {
    const { running, discovered, processed, errors, started_at, finished_at } = status;
    if (running) {
        return (
            <>
                <mark data-status="running">Scanning</mark>
                <p>
                    {started_at !== null && (
                        <>
                            Started at <Moment seconds={started_at}>{formatClock(started_at)}</Moment>.{" "}
                        </>
                    )}
                    rawr reads each file on disk and updates the index.
                </p>
                <progress
                    max={discovered || undefined}
                    value={discovered > 0 ? processed : undefined}
                    aria-label={`Scan progress: ${formatNumber(processed)} of ${formatNumber(discovered)} files`}
                />
            </>
        );
    }
    return (
        <>
            <p>
                <mark data-status="idle">Idle</mark>
                {errors > 0 && <mark data-status="errors">{plural(errors, "error")}</mark>}
            </p>
            <p>
                {finished_at === null ? (
                    "No scan has run since the server started."
                ) : (
                    <>
                        The last scan finished on <Moment seconds={finished_at} />
                        {started_at !== null && `, in ${formatDuration(finished_at - started_at)}`}.
                    </>
                )}
            </p>
        </>
    );
}
