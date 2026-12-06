// The hash router: the current route in a store, kept in step with
// `location.hash`. An old address is replaced by its new form.

import type { Router, RouteState } from "../route";
import { parseHash, redirectOf } from "../route";
import { createStore } from "../store";

function current(): RouteState {
    const redirect = redirectOf(window.location.hash);
    if (redirect !== null) history.replaceState(null, "", redirect);
    return parseHash(window.location.hash);
}

export function createHashRouter(): Router {
    const routeStore = createStore<RouteState>(current());
    window.addEventListener("hashchange", () => routeStore.set(current()));
    return {
        routeStore,
        navigate(hash, options = {}) {
            if (options.replace) {
                history.replaceState(null, "", hash);
                // replaceState fires no hashchange: update the store by hand.
                routeStore.set(parseHash(hash));
            } else {
                // Assigning location.hash fires hashchange, which updates the store.
                window.location.hash = hash;
            }
        },
        back: () => history.back(),
    };
}
