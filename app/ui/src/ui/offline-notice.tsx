import { serverState } from "../lib/sync/sync";
import { formatAge } from "../lib/wording";
import { useApp } from "./app-context";
import { useStore } from "./use-store";

/** Slim, never modal: the page works from the copy on this device while the server is away. */
export function OfflineNotice() {
    const { sync, now } = useApp();
    const state = useStore(sync.syncStore);
    if (state.status !== "ready" || serverState(state) !== "offline") return null;
    return (
        <p id="offline" role="status">
            Can’t reach the library server. Showing the copy on this device
            {state.fetchedAt === null ? "" : `, from ${formatAge(state.fetchedAt, now())}`}.
        </p>
    );
}
