import type { SyncState } from "../lib/sync/sync";
import { describeFailure, formatBytes, plural } from "../lib/wording";
import { useApp } from "./app-context";

/** The library cannot show yet: downloading it for the first time, preparing it, or no copy and no server. */
export function BootState({ state, preparing }: { state: SyncState; preparing: number | null }) {
    const { sync } = useApp();
    if (preparing !== null) {
        return (
            <section id="boot" aria-labelledby="boot-title" aria-busy="true">
                <h2 id="boot-title">Opening the catalogue…</h2>
                <p>Indexing {plural(preparing, "work")} for search and filters.</p>
            </section>
        );
    }
    if (state.status === "failed") {
        return (
            <section id="boot" aria-labelledby="boot-title">
                <h2 id="boot-title">Nothing here yet</h2>
                <p>Nothing is saved on this device, and the library server isn’t answering. Is it awake?</p>
                {state.error?.kind === "error" && <small>{describeFailure(state.error)}</small>}
                <p>
                    <button className="primary" type="button" onClick={() => void sync.refresh()}>
                        Try again
                    </button>
                </p>
            </section>
        );
    }
    const known = state.total !== null && state.total > 0;
    return (
        <section id="boot" aria-labelledby="boot-title" aria-busy="true">
            <h2 id="boot-title">Downloading your library…</h2>
            <p>The first visit fetches the whole index. Every later visit starts at once from this device.</p>
            {known && <progress value={state.received} max={state.total ?? undefined} aria-label="Download progress" />}
            <small>
                {known
                    ? `${formatBytes(state.received)} of ${formatBytes(state.total ?? 0)}`
                    : state.received > 0
                      ? `${formatBytes(state.received)} received`
                      : ""}
            </small>
        </section>
    );
}
