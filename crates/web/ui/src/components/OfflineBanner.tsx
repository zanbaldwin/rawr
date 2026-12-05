import { useSyncState } from "../hooks/useSync";
import { formatAge } from "../lib/wording";

/** Slim, never modal. Shown only when we have data but can't reach the
 * library server. */
export function OfflineBanner() {
    const state = useSyncState();
    if (state.status !== "ready" || state.online || state.refreshing) return null;
    const age = state.fetchedAt ? ` — showing data from ${formatAge(state.fetchedAt, Date.now())}` : "";
    return <p>Can’t reach the library{age}</p>;
}
