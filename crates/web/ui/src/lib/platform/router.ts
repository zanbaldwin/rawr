// The hash router: the current route in a store, kept in step with
// `location.hash`.

import type { RouteState } from "../route";
import { parseHash } from "../route";
import type { Store } from "../store";
import { createStore } from "../store";

export const routeStore: Store<RouteState> = createStore<RouteState>(parseHash(window.location.hash));

export function navigate(hash: string, opts: { replace?: boolean } = {}): void {
    if (opts.replace) {
        history.replaceState(null, "", hash);
        // replaceState fires no hashchange — update the store by hand.
        routeStore.set(parseHash(hash));
    } else {
        // Assigning location.hash fires hashchange, which updates the store.
        window.location.hash = hash;
    }
}

/** Call once from main. */
export function attachRouter(): void {
    window.addEventListener("hashchange", () => {
        routeStore.set(parseHash(window.location.hash));
    });
}
