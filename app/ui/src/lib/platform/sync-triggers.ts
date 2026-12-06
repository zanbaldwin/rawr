import type { Sync } from "../sync/sync";

/** Revalidate the index when the page comes back to the foreground or the
 * network returns. Call once from main. */
export function attachSyncTriggers(sync: Sync): void {
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            void sync.revalidate();
        } else {
            // iOS suspends the process; a request surviving into the freezer
            // comes back as a stuck spinner. Start fresh on foreground.
            sync.abort();
        }
    });
    // bfcache restores don't fire visibilitychange reliably.
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) void sync.revalidate();
    });
    // A fast positive only — the request itself is the real probe.
    window.addEventListener("online", () => void sync.revalidate());
}
