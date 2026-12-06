import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { StorageUse } from "../../lib/app";
import type { ServerState } from "../../lib/sync/sync";
import { serverState } from "../../lib/sync/sync";
import { formatAge, formatBytes, formatNumber } from "../../lib/wording";
import { useApp } from "../app-context";
import { NEEDS_SERVER } from "../entry/get-work";
import { Icon } from "../icon";
import type { Report } from "../status-line";
import { useStore } from "../use-store";

const SERVER_WORDS: Readonly<Record<ServerState, string>> = {
    reachable: "reachable",
    checking: "checking…",
    offline: "not answering",
};

/** This device: the copy of the index, its sync with the server, and the way to start again from nothing. */
export function Device({ report }: { report: Report }) {
    const { sync, now, estimateStorage, clearCache } = useApp();
    const state = useStore(sync.syncStore);
    const library = useStore(sync.libraryStore);
    const [used, setUsed] = useState<StorageUse | null>(null);
    const [asking, setAsking] = useState(false);

    useEffect(() => {
        let current = true;
        void estimateStorage().then((estimate) => {
            if (current) setUsed(estimate);
        });
        return () => {
            current = false;
        };
    }, [estimateStorage]);

    const refresh = async () => {
        await sync.refresh();
        const { error } = sync.syncStore.get();
        report(
            error === null ? "The library is up to date." : `Couldn’t refresh the library: ${error}`,
            error !== null,
        );
    };
    const ask = (open: boolean) => {
        flushSync(() => setAsking(open));
        document.getElementById(open ? "clear-keep" : "clear-ask")?.focus();
    };
    const server = serverState(state);
    const ago = (seconds: number | null) => (seconds === null ? "never" : formatAge(seconds, now()));

    return (
        <section id="device" aria-labelledby="device-title">
            <header>
                <h3 id="device-title">Device and sync</h3>
                <p>This device keeps a copy of the index, so that the catalogue works without the server.</p>
            </header>
            <section id="sync" aria-labelledby="sync-title">
                <h4 id="sync-title">Sync</h4>
                <dl>
                    <dt>Library</dt>
                    <dd>
                        {library
                            ? `${formatNumber(library.count)} works, target “${library.target}”`
                            : "not downloaded"}
                    </dd>
                    <dt>Synced</dt>
                    <dd>{ago(state.fetchedAt)}</dd>
                    <dt>Checked</dt>
                    <dd>{ago(state.checkedAt)}</dd>
                    {library && library.snapshot !== "" && (
                        <>
                            <dt>Snapshot</dt>
                            <dd>
                                <code>{library.snapshot}</code>
                            </dd>
                        </>
                    )}
                    <dt>Server</dt>
                    <dd data-status={server}>{SERVER_WORDS[server]}</dd>
                    <dt>Last error</dt>
                    <dd>{state.error ?? "—"}</dd>
                </dl>
                <menu>
                    <li>
                        <button type="button" disabled={state.refreshing} onClick={() => void refresh()}>
                            <Icon name="refresh" />
                            <span>{state.refreshing ? "Refreshing…" : "Refresh now"}</span>
                        </button>
                    </li>
                </menu>
            </section>
            <section id="storage-use" aria-labelledby="storage-use-title">
                <h4 id="storage-use-title">This device</h4>
                <dl>
                    <dt>Browser storage</dt>
                    <dd>
                        {used
                            ? `${formatBytes(used.used)} used${used.quota === null ? "" : ` of ${formatBytes(used.quota)}`}`
                            : "unknown"}
                    </dd>
                </dl>
                <p>When the catalogue shows old data, clear the copy on this device and fetch it again.</p>
                <menu>
                    <li>
                        <button
                            className="danger"
                            type="button"
                            id="clear-ask"
                            aria-expanded={asking}
                            aria-controls="clear-confirm"
                            disabled={server !== "reachable"}
                            title={server === "reachable" ? undefined : NEEDS_SERVER}
                            onClick={() => ask(!asking)}
                        >
                            Clear cache and refetch…
                        </button>
                    </li>
                </menu>
                <section id="clear-confirm" aria-label="Clear the cache and refetch?" hidden={!asking}>
                    <p>
                        This deletes the copy of the index and the app’s files on this device, then reloads the page,
                        which downloads the whole index again.
                    </p>
                    <menu>
                        <li>
                            <button
                                className="primary danger"
                                type="button"
                                disabled={server !== "reachable"}
                                title={server === "reachable" ? undefined : NEEDS_SERVER}
                                onClick={() => void clearCache()}
                            >
                                Clear and refetch
                            </button>
                        </li>
                        <li>
                            <button type="button" id="clear-keep" onClick={() => ask(false)}>
                                Keep the copy
                            </button>
                        </li>
                    </menu>
                </section>
            </section>
        </section>
    );
}
