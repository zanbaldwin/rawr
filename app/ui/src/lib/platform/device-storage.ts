// The browser's storage on this device: how much the app uses, and the way
// to start again from nothing.

import type { StorageUse } from "../app";
import type { Sync } from "../sync/sync";

export async function estimateStorage(): Promise<StorageUse | null> {
    const estimate = await navigator.storage?.estimate?.().catch(() => null);
    if (estimate?.usage === undefined) return null;
    return { used: estimate.usage, quota: estimate.quota ?? null };
}

/** Deletes the library copy and the app's caches, then reloads the page, which fetches everything again. */
export async function clearCache(sync: Sync): Promise<void> {
    try {
        await sync.clear();
        if ("caches" in window) {
            for (const key of await caches.keys()) await caches.delete(key);
        }
    } catch {
        // Whatever is left, the reloaded page fetches the index again.
    } finally {
        location.reload();
    }
}
